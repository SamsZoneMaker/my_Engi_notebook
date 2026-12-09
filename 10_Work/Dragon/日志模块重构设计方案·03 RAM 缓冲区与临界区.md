---
type: knowledge
project: Dragon
---
> [!info] 本篇是 [[日志模块重构设计方案]] 的一部分

## 9. RAM 缓冲区管理

### 9.1 数据结构定义

```c
// ww_log_ram.h

/**
 * 单条日志条目结构
 * 说明:
 * - encode_mode下,每条日志可能包含1-3个U32数据
 * - entry[0]: 编码的位置信息(文件ID+行号+级别)
 * - entry[1]: 可选参数1
 * - entry[2]: 可选参数2
 */
typedef struct {
    U32 entry[3];       // 最多3个U32数据
    U8  entry_count;    // 实际有效的entry数量(1-3)
    U8  read_flag;      // 读取标志: 0=未读, 1=已读
    U16 reserved;       // 保留,用于对齐
} LOG_ENTRY_T;

/**
 * RAM日志缓冲区管理结构
 * 说明:
 * - 使用环形缓冲区管理
 * - 支持热重启保留(通过特殊链接脚本段配置)
 */
typedef struct {
    U32 magic_head;                              // 魔数头,用于校验(0x4C4F4748='LOGH')
    U16 entry_head;                              // 读指针(最老的日志位置)
    U16 entry_tail;                              // 写指针(下一条日志写入位置)
    U32 write_count;                             // 累计写入计数(用于生成序列号)
    U32 read_count;                              // 累计读取计数
    U32 overflow_count;                          // 溢出计数(缓冲区满导致的丢弃)
    LOG_ENTRY_T entries[CONFIG_WW_LOG_RAM_ENTRY_NUM];  // 日志条目数组
    U32 magic_tail;                              // 魔数尾,用于校验(0x4C4F4754='LOGT')
} WW_LOG_RAM_T;

/**
 * 全局日志缓冲区
 * 说明:
 * - 使用__attribute__((section(".noinit")))放到特殊段,热重启不清零
 * - 冷启动时需要检查magic数来判断是否有效
 */
#ifdef CONFIG_WW_LOG_RAM_PERSISTENT
__attribute__((section(".noinit"))) WW_LOG_RAM_T g_log_ram;
#else
WW_LOG_RAM_T g_log_ram;
#endif
```

### 9.2 缓冲区初始化

```c
// ww_log_ram.c

/**
 * 日志缓冲区初始化
 * 
 * @param force_clear  是否强制清空: 1=清空, 0=尝试保留
 * 
 * 说明:
 * - 系统初始化时调用
 * - 如果检测到有效的魔数且force_clear=0,则保留现有日志
 * - 否则清空缓冲区
 */
void log_ram_init(U8 force_clear) {
    U8 valid = 0;
    
    #ifdef CONFIG_WW_LOG_RAM_PERSISTENT
    // 检查魔数是否有效
    if (g_log_ram.magic_head == 0x4C4F4748 && 
        g_log_ram.magic_tail == 0x4C4F4754 &&
        !force_clear) {
        
        // 进一步检查数据一致性
        if (g_log_ram.entry_head < CONFIG_WW_LOG_RAM_ENTRY_NUM &&
            g_log_ram.entry_tail < CONFIG_WW_LOG_RAM_ENTRY_NUM) {
            valid = 1;
            
            #ifdef DEBUG
            uart_printf("Log buffer preserved after warm reset\n");
            uart_printf("  Head: %d, Tail: %d, Count: %d\n",
                      g_log_ram.entry_head, g_log_ram.entry_tail,
                      log_ram_get_count());
            #endif
        }
    }
    #endif
    
    if (!valid) {
        // 魔数无效或强制清空,初始化缓冲区
        memset(&g_log_ram, 0, sizeof(g_log_ram));
        g_log_ram.magic_head = 0x4C4F4748;
        g_log_ram.magic_tail = 0x4C4F4754;
        g_log_ram.entry_head = 0;
        g_log_ram.entry_tail = 0;
        
        #ifdef DEBUG
        uart_printf("Log buffer initialized\n");
        #endif
    }
}

/**
 * 检查缓冲区是否为空
 */
static inline U8 log_ram_is_empty(void) {
    return (g_log_ram.entry_head == g_log_ram.entry_tail);
}

/**
 * 检查缓冲区是否已满
 */
static inline U8 log_ram_is_full(void) {
    U16 next_tail = (g_log_ram.entry_tail + 1) % CONFIG_WW_LOG_RAM_ENTRY_NUM;
    return (next_tail == g_log_ram.entry_head);
}

/**
 * 获取缓冲区中的日志条数
 */
U16 log_ram_get_count(void) {
    if (g_log_ram.entry_tail >= g_log_ram.entry_head) {
        return g_log_ram.entry_tail - g_log_ram.entry_head;
    } else {
        return CONFIG_WW_LOG_RAM_ENTRY_NUM - g_log_ram.entry_head + g_log_ram.entry_tail;
    }
}
```

```mermaid
graph TD
    A(开始) --> B{是否配置热重启保留?}
    B -- 是 --> C{检查魔数是否正确?}
    C -- 是 --> D{检查指针是否在有效范围?}
    D -- 是 --> E[保留现有数据]
    
    B -- 否 --> F[清空并初始化]
    C -- 否 --> F
    D -- "否 (任一检查失败)" --> F

    F --> G[设置魔数]
    G --> H(结束)
    E --> H(结束)

```

### 9.3 日志写入操作

```c
// ww_log_ram.c

/**
 * 向RAM缓冲区写入一条日志
 * 
 * @param entry0   编码的位置信息(必需)
 * @param entry1   参数1(可选,0表示无效)
 * @param entry2   参数2(可选,0表示无效)
 * 
 * @return 0=成功, -1=失败
 * 
 * 说明:
 * - 此函数需要临界区保护
 * - 如果缓冲区满,根据策略处理(覆盖或丢弃)
 */
int log_ram_write_entry(U32 entry0, U32 entry1, U32 entry2) {
    U16 next_tail;
    LOG_ENTRY_T *p_entry;
    U8 entry_count = 1;
    
    // 计算有效entry数量
    if (entry1 != 0) entry_count = 2;
    if (entry2 != 0) entry_count = 3;
    
    // 临界区保护开始
    ENTER_CRITICAL_SECTION();
    
    // 检查是否满
    if (log_ram_is_full()) {
        // 获取级别,判断是否为ERROR
        U8 level = LOG_DECODE_LEVEL(entry0);
        
        if (level == WW_LOG_LEVEL_ERR) {
            // ERROR级别日志,检查最老的日志是否已读
            if (g_log_ram.entries[g_log_ram.entry_head].read_flag == 0) {
                // 未读,不能覆盖,记录溢出
                g_log_ram.overflow_count++;
                EXIT_CRITICAL_SECTION();
                return -1;
            }
        }
        
        // 非ERROR或已读,可以覆盖,head前移
        g_log_ram.entry_head = (g_log_ram.entry_head + 1) % CONFIG_WW_LOG_RAM_ENTRY_NUM;
        g_log_ram.overflow_count++;
    }
    
    // 写入日志到tail位置
    p_entry = &g_log_ram.entries[g_log_ram.entry_tail];
    p_entry->entry[0] = entry0;
    p_entry->entry[1] = entry1;
    p_entry->entry[2] = entry2;
    p_entry->entry_count = entry_count;
    p_entry->read_flag = 0;  // 标记为未读
    
    // 更新tail指针
    next_tail = (g_log_ram.entry_tail + 1) % CONFIG_WW_LOG_RAM_ENTRY_NUM;
    g_log_ram.entry_tail = next_tail;
    
    // 更新写入计数
    g_log_ram.write_count++;
    
    // 临界区保护结束
    EXIT_CRITICAL_SECTION();
    
    return 0;
}
```

### 9.4 日志读取操作

```c
// ww_log_ram.c

/**
 * 从RAM缓冲区读取一条日志
 * 
 * @param p_entry  输出参数,保存读取的日志条目
 * 
 * @return 0=成功, -1=缓冲区为空
 * 
 * 说明:
 * - 读取后不删除,只标记为已读
 * - 工具可以多次读取同一条日志
 */
int log_ram_read_entry(LOG_ENTRY_T *p_entry) {
    LOG_ENTRY_T *p_src;
    
    if (p_entry == NULL) {
        return -1;
    }
    
    ENTER_CRITICAL_SECTION();
    
    // 检查是否为空
    if (log_ram_is_empty()) {
        EXIT_CRITICAL_SECTION();
        return -1;
    }
    
    // 从head位置读取
    p_src = &g_log_ram.entries[g_log_ram.entry_head];
    
    // 复制数据
    memcpy(p_entry, p_src, sizeof(LOG_ENTRY_T));
    
    // 标记为已读
    p_src->read_flag = 1;
    
    // head指针前移
    g_log_ram.entry_head = (g_log_ram.entry_head + 1) % CONFIG_WW_LOG_RAM_ENTRY_NUM;
    
    // 更新读取计数
    g_log_ram.read_count++;
    
    EXIT_CRITICAL_SECTION();
    
    return 0;
}

/**
 * 清空RAM缓冲区
 * 
 * 说明:
 * - 仅清空日志数据,保留统计信息
 */
void log_ram_clear(void) {
    ENTER_CRITICAL_SECTION();
    
    g_log_ram.entry_head = 0;
    g_log_ram.entry_tail = 0;
    
    // 可选:清空所有条目的read_flag
    for (int i = 0; i < CONFIG_WW_LOG_RAM_ENTRY_NUM; i++) {
        g_log_ram.entries[i].read_flag = 0;
    }
    
    EXIT_CRITICAL_SECTION();
}

/**
 * 获取缓冲区统计信息
 */
void log_ram_get_stats(U32 *p_write, U32 *p_read, U32 *p_overflow) {
    ENTER_CRITICAL_SECTION();
    
    if (p_write) *p_write = g_log_ram.write_count;
    if (p_read) *p_read = g_log_ram.read_count;
    if (p_overflow) *p_overflow = g_log_ram.overflow_count;
    
    EXIT_CRITICAL_SECTION();
}
```

### 9.5 环形缓冲区工作示例

让我用一个具体的例子说明环形缓冲区的工作过程。假设缓冲区大小为 8:

```
初始状态:
位置:  0    1    2    3    4    5    6    7
      [ ]  [ ]  [ ]  [ ]  [ ]  [ ]  [ ]  [ ]
       ↑
    Head=Tail=0 (空)

写入3条日志后:
位置:  0    1    2    3    4    5    6    7
      [X]  [X]  [X]  [ ]  [ ]  [ ]  [ ]  [ ]
       ↑              ↑
      Head=0       Tail=3

读取1条日志后:
位置:  0    1    2    3    4    5    6    7
      [R]  [X]  [X]  [ ]  [ ]  [ ]  [ ]  [ ]
            ↑         ↑
         Head=1    Tail=3

继续写入6条日志(会翻转):
位置:  0    1    2    3    4    5    6    7
      [X]  [R]  [X]  [X]  [X]  [X]  [X]  [X]
       ↑    ↑
    Tail=1 Head=1 (满)

注: [X]=有效数据, [R]=已读数据, [ ]=空
```

------

## 10. 临界区保护

### 10.1 临界区保护的必要性

在多任务或中断环境下,如果不加保护,可能出现以下问题:

1. **数据竞争**
   - 两个任务同时修改`entry_tail`
   - 导致某些日志丢失或覆盖
2. **不一致状态**
   - 任务 A 正在写入数据
   - 任务 B 读取了不完整的数据
3. **指针错乱**
   - head 和 tail 指针被并发修改
   - 导致环形缓冲区逻辑错误

### 10.2 保护方案设计

```c
// ww_log_critical.h

/**
 * 临界区保护的实现方式
 * 
 * 根据系统环境选择合适的保护方式:
 * 1. 裸机系统:使用关中断
 * 2. RTOS系统:使用互斥锁或关调度器
 */

#ifdef USE_RTOS
    // ========== RTOS环境:使用互斥锁 ==========
    #include "cmsis_os.h"
    
    extern osMutexId_t g_log_mutex;
    
    #define ENTER_CRITICAL_SECTION()  osMutexAcquire(g_log_mutex, osWaitForever)
    #define EXIT_CRITICAL_SECTION()   osMutexRelease(g_log_mutex)
    
    // 初始化互斥锁
    #define INIT_CRITICAL_SECTION() \
        do { \
            g_log_mutex = osMutexNew(NULL); \
        } while(0)

#else
    // ========== 裸机环境:使用关中断 ==========
    
    // ARM Cortex-M系列
    #ifdef __ARM_ARCH
        #define ENTER_CRITICAL_SECTION() \
            do { \
                __disable_irq(); \
            } while(0)
        
        #define EXIT_CRITICAL_SECTION() \
            do { \
                __enable_irq(); \
            } while(0)
    
    // 其他架构可以添加对应的实现
    #else
        #error "Unsupported architecture for critical section"
    #endif
    
    #define INIT_CRITICAL_SECTION()  // 裸机无需初始化
#endif
```

### 10.3 中断中使用日志的注意事项

在中断服务程序(ISR)中使用日志需要特别小心:

```c
/**
 * 中断中不能使用互斥锁!
 * 如果在RTOS环境下,ISR中需要单独的保护机制
 */
#ifdef USE_RTOS

// 中断专用的临界区保护
#define ENTER_CRITICAL_SECTION_ISR() \
    do { \
        __disable_irq(); \
    } while(0)

#define EXIT_CRITICAL_SECTION_ISR() \
    do { \
        __enable_irq(); \
    } while(0)

// ISR专用的日志写入函数
int log_ram_write_entry_isr(U32 entry0, U32 entry1, U32 entry2) {
    // 使用关中断而不是互斥锁
    ENTER_CRITICAL_SECTION_ISR();
    
    // ... 写入逻辑与普通函数相同
    
    EXIT_CRITICAL_SECTION_ISR();
    
    return 0;
}

#endif
```

### 10.4 优化临界区时间

临界区应该尽可能短,避免影响系统实时性:

**好的做法:**

```c
int log_ram_write_entry(U32 entry0, U32 entry1, U32 entry2) {
    U16 next_tail;
    LOG_ENTRY_T *p_entry;
    
    // 先在临界区外做准备工作
    U8 entry_count = 1;
    if (entry1 != 0) entry_count = 2;
    if (entry2 != 0) entry_count = 3;
    
    // 只在真正需要保护的地方使用临界区
    ENTER_CRITICAL_SECTION();
    
    // 快速检查和更新
    if (log_ram_is_full()) {
        // 简单处理
        g_log_ram.entry_head = (g_log_ram.entry_head + 1) % CONFIG_WW_LOG_RAM_ENTRY_NUM;
    }
    
    // 快速写入
    p_entry = &g_log_ram.entries[g_log_ram.entry_tail];
    p_entry->entry[0] = entry0;
    p_entry->entry[1] = entry1;
    p_entry->entry[2] = entry2;
    p_entry->entry_count = entry_count;
    
    // 更新指针
    g_log_ram.entry_tail = (g_log_ram.entry_tail + 1) % CONFIG_WW_LOG_RAM_ENTRY_NUM;
    
    EXIT_CRITICAL_SECTION();
    
    return 0;
}
```

**不好的做法:**

```c
int log_ram_write_entry_bad(U32 entry0, U32 entry1, U32 entry2) {
    ENTER_CRITICAL_SECTION();
    
    // 在临界区内做太多事情
    U8 entry_count = 1;
    if (entry1 != 0) entry_count = 2;
    if (entry2 != 0) entry_count = 3;
    
    // 复杂的判断逻辑
    if (log_ram_is_full()) {
        U8 level = LOG_DECODE_LEVEL(entry0);
        if (level == WW_LOG_LEVEL_ERR) {
            // 更多复杂判断...
        }
    }
    
    // UART输出(非常耗时!)
    uart_printf("LOG: %08X\n", entry0);
    
    // ... 
    
    EXIT_CRITICAL_SECTION();  // 临界区太长了!
    
    return 0;
}
```

### 10.5 无锁队列(高级选项)

对于高性能要求,可以考虑使用无锁环形缓冲区:

```c
/**
 * 单生产者单消费者无锁环形缓冲区
 * 
 * 说明:
 * - 适用于一个任务写入,一个任务读取的场景
 * - 使用内存屏障保证顺序
 * - 无需互斥锁,性能更高
 */

// 内存屏障宏定义
#define MEMORY_BARRIER()  __sync_synchronize()

int log_ram_write_entry_lockfree(U32 entry0, U32 entry1, U32 entry2) {
    U16 next_tail;
    LOG_ENTRY_T *p_entry;
    
    // 计算下一个tail位置
    next_tail = (g_log_ram.entry_tail + 1) % CONFIG_WW_LOG_RAM_ENTRY_NUM;
    
    // 检查是否满(不能等于head)
    if (next_tail == g_log_ram.entry_head) {
        return -1;  // 满了
    }
    
    // 写入数据
    p_entry = &g_log_ram.entries[g_log_ram.entry_tail];
    p_entry->entry[0] = entry0;
    p_entry->entry[1] = entry1;
    p_entry->entry[2] = entry2;
    
    // 内存屏障,确保数据写入完成
    MEMORY_BARRIER();
    
    // 更新tail(这是唯一会被写端修改的变量)
    g_log_ram.entry_tail = next_tail;
    
    return 0;
}

int log_ram_read_entry_lockfree(LOG_ENTRY_T *p_entry) {
    LOG_ENTRY_T *p_src;
    
    // 检查是否为空
    if (g_log_ram.entry_head == g_log_ram.entry_tail) {
        return -1;  // 空
    }
    
    // 读取数据
    p_src = &g_log_ram.entries[g_log_ram.entry_head];
    memcpy(p_entry, p_src, sizeof(LOG_ENTRY_T));
    
    // 内存屏障
    MEMORY_BARRIER();
    
    // 更新head(这是唯一会被读端修改的变量)
    g_log_ram.entry_head = (g_log_ram.entry_head + 1) % CONFIG_WW_LOG_RAM_ENTRY_NUM;
    
    return 0;
}
```

**注意:** 无锁队列实现复杂,需要对内存模型有深入理解。建议先使用互斥锁方案,确认性能瓶颈后再考虑优化。
