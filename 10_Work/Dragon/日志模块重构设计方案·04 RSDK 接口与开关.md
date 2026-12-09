---
type: knowledge
project: Dragon
---
> [!info] 本篇是 [[日志模块重构设计方案]] 的一部分

## 11. RSDK 接口设计

### 11.1 接口需求

RSDK(Runtime SDK)接口需要提供以下功能:

1. 查询日志缓冲区状态
2. 批量读取日志
3. 清空日志缓冲区
4. 动态调整日志级别

### 11.2 数据结构定义

```c
// ww_log_api.h

/**
 * 日志缓冲区信息结构
 */
typedef struct {
    U16 total_count;        // 缓冲区总容量
    U16 used_count;         // 当前使用的条目数
    U32 write_count;        // 累计写入次数
    U32 read_count;         // 累计读取次数
    U32 overflow_count;     // 溢出次数
} LOG_RAM_INFO_T;
```

### 11.3 API 函数实现

```c
// ww_log_api.c

/**
 * 获取RAM缓冲区状态
 * 
 * @param p_info  输出参数,保存缓冲区信息
 */
void log_api_get_ram_info(LOG_RAM_INFO_T *p_info) {
    if (p_info == NULL) return;
    
    ENTER_CRITICAL_SECTION();
    
    p_info->total_count = CONFIG_WW_LOG_RAM_ENTRY_NUM;
    p_info->used_count = log_ram_get_count();
    p_info->write_count = g_log_ram.write_count;
    p_info->read_count = g_log_ram.read_count;
    p_info->overflow_count = g_log_ram.overflow_count;
    
    EXIT_CRITICAL_SECTION();
}

/**
 * 批量读取日志
 * 
 * @param buffer      输出缓冲区
 * @param max_count   最多读取的条目数
 * 
 * @return 实际读取的条目数
 * 
 * 说明:
 * - 读取后日志不会被删除,只是标记为已读
 * - 工具可以多次读取
 */
int log_api_read_entries(LOG_ENTRY_T *buffer, int max_count) {
    int count = 0;
    
    if (buffer == NULL || max_count <= 0) {
        return 0;
    }
    
    while (count < max_count) {
        if (log_ram_read_entry(&buffer[count]) != 0) {
            break;  // 缓冲区已空
        }
        count++;
    }
    
    return count;
}

/**
 * 清空RAM缓冲区
 */
void log_api_clear_ram(void) {
    log_ram_clear();
}
```

### 11.4 命令行接口

```c
// ww_log_api.c

/**
 * 命令行解析实现
 * 
 * @param cmd  命令字符串
 * 
 * 支持的命令:
 * - "log info"         : 获取缓冲区信息
 * - "log read <n>"     : 读取n条日志
 * - "log clear"        : 清空缓冲区
 * - "log level <n>"    : 动态设置日志级别
 */
void log_api_cmd_handler(const char *cmd) {
    if (strncmp(cmd, "log info", 8) == 0) {
        // 获取并显示缓冲区信息
        LOG_RAM_INFO_T info;
        log_api_get_ram_info(&info);
        uart_printf("Log Buffer Status:\n");
        uart_printf("  Total: %d\n", info.total_count);
        uart_printf("  Used: %d\n", info.used_count);
        uart_printf("  Write: %u\n", info.write_count);
        uart_printf("  Read: %u\n", info.read_count);
        uart_printf("  Overflow: %u\n", info.overflow_count);
    }
    else if (strncmp(cmd, "log read", 8) == 0) {
        // 读取日志
        int n = atoi(cmd + 9);  // 提取数字
        if (n <= 0 || n > 100) {
            uart_printf("Invalid count (1-100)\n");
            return;
        }
        
        LOG_ENTRY_T entries[100];
        int count = log_api_read_entries(entries, n);
        
        uart_printf("Read %d log entries:\n", count);
        for (int i = 0; i < count; i++) {
            uart_printf("[%d] ", i);
            for (int j = 0; j < entries[i].entry_count; j++) {
                uart_printf("%08X ", entries[i].entry[j]);
            }
            uart_printf("\n");
        }
    }
    else if (strncmp(cmd, "log clear", 9) == 0) {
        // 清空缓冲区
        log_api_clear_ram();
        uart_printf("Log buffer cleared\n");
    }
    else if (strncmp(cmd, "log level", 9) == 0) {
        // 动态设置日志级别
        int level = atoi(cmd + 10);
        if (level >= 0 && level <= 4) {
            extern U8 g_log_level_runtime;
            g_log_level_runtime = level;
            uart_printf("Log level set to %d\n", level);
        } else {
            uart_printf("Invalid level (0-4)\n");
        }
    }
    else {
        uart_printf("Unknown log command\n");
        uart_printf("Usage:\n");
        uart_printf("  log info\n");
        uart_printf("  log read <count>\n");
        uart_printf("  log clear\n");
        uart_printf("  log level <0-4>\n");
    }
}
```

### 11.5 集成到系统命令行

```c
// main.c 或 cli.c

// 命令表
typedef struct {
    const char *cmd;
    void (*handler)(const char *);
} CLI_CMD_T;

const CLI_CMD_T g_cli_cmds[] = {
    {"log", log_api_cmd_handler},
    {"help", cmd_help},
    {"reset", cmd_reset},
    // ... 其他命令
};

// 命令分发函数
void cli_process_cmd(const char *cmd_line) {
    for (int i = 0; i < sizeof(g_cli_cmds)/sizeof(CLI_CMD_T); i++) {
        int len = strlen(g_cli_cmds[i].cmd);
        if (strncmp(cmd_line, g_cli_cmds[i].cmd, len) == 0) {
            g_cli_cmds[i].handler(cmd_line);
            return;
        }
    }
    uart_printf("Unknown command\n");
}
```

------

## 12. 动态/静态开关实现

### 12.1 静态开关(编译时)

静态开关通过宏定义实现,在编译时决定某段代码是否包含。

```c
// ww_log_config.h

// ============ 全局日志开关 ============
#define CONFIG_WW_LOG_ENABLE  1  // 1=启用日志, 0=完全禁用

// ============ 子模块静态开关 ============
#define CONFIG_WW_LOG_MOD_INIT_EN      // 定义则启用
#define CONFIG_WW_LOG_MOD_SENSOR_EN    // 定义则启用
// #undef CONFIG_WW_LOG_MOD_MOTOR_EN   // 不定义则禁用
```

使用示例:

```c
// 在ww_log.h中

#if CONFIG_WW_LOG_ENABLE
    // 日志功能启用
    #ifdef CONFIG_WW_LOG_MOD_INIT_EN
        #define WW_INIT_LOG_ERR(fmt, ...)  TEST_LOG_ERR_MSG(fmt, ##__VA_ARGS__)
    #else
        #define WW_INIT_LOG_ERR(fmt, ...)  // 空实现,编译后无任何代码
    #endif
#else
    // 日志功能完全禁用,所有宏都为空
    #define WW_INIT_LOG_ERR(fmt, ...)
    #define TEST_LOG_ERR_MSG(fmt, ...)
    // ...
#endif
```

**静态开关的优势:**

- 编译后完全不占用代码空间
- 无运行时开销
- 适合长期不需要的日志

**静态开关的劣势:**

- 需要重新编译才能改变
- 不够灵活

### 12.2 动态开关(运行时)

动态开关通过运行时变量实现,可以在系统运行过程中改变日志行为。

#### 12.2.1 全局日志级别控制

```c
// ww_log.c

/**
 * 运行时日志级别
 * 说明:
 * - 初始值为配置的默认级别
 * - 可通过API或命令动态修改
 * - 优先级高于编译时配置
 */
volatile U8 g_log_level_runtime = CONFIG_WW_LOG_LEVEL_DEFAULT;

/**
 * 设置运行时日志级别
 * 
 * @param level  新的日志级别(0-4)
 * 
 * @return 0=成功, -1=参数错误
 */
int log_set_level(U8 level) {
    if (level > WW_LOG_LEVEL_DBG) {
        return -1;
    }
    
    g_log_level_runtime = level;
    return 0;
}

/**
 * 获取当前日志级别
 */
U8 log_get_level(void) {
    return g_log_level_runtime;
}
```

在日志函数中检查运行时级别:

```c
// ww_log_encode.c

void log_encode_write_internal(U32 encoded, ...) {
    U8 level = LOG_DECODE_LEVEL(encoded);
    
    // 运行时级别过滤
    if (level > g_log_level_runtime) {
        return;  // 级别不够,直接返回
    }
    
    // 后续处理...
}
```

#### 12.2.2 按模块控制

更细粒度的控制可以为每个模块单独设置级别:

```c
// ww_log_config.h

/**
 * 模块ID定义
 */
typedef enum {
    LOG_MOD_INIT = 0,
    LOG_MOD_SENSOR,
    LOG_MOD_MOTOR,
    LOG_MOD_COMM,
    LOG_MOD_MAX
} LOG_MODULE_E;
// ww_log.c

/**
 * 每个模块的日志级别
 * 说明:
 * - 数组索引对应LOG_MODULE_E
 * - 值为日志级别(0-4)
 * - 0xFF表示禁用该模块日志
 */
U8 g_log_module_level[LOG_MOD_MAX] = {
    WW_LOG_LEVEL_ERR,  // INIT模块
    WW_LOG_LEVEL_WRN,  // SENSOR模块
    WW_LOG_LEVEL_INF,  // MOTOR模块
    WW_LOG_LEVEL_DBG,  // COMM模块
};

/**
 * 设置指定模块的日志级别
 */
int log_set_module_level(LOG_MODULE_E module, U8 level) {
    if (module >= LOG_MOD_MAX || level > WW_LOG_LEVEL_DBG) {
        return -1;
    }
    
    g_log_module_level[module] = level;
    return 0;
}
```

带模块 ID 的日志宏:

```c
// ww_log.h

#define WW_INIT_LOG_ERR(fmt, ...) \
    LOG_WITH_MODULE(LOG_MOD_INIT, WW_LOG_LEVEL_ERR, fmt, ##__VA_ARGS__)

#define LOG_WITH_MODULE(mod, level, fmt, ...) \
    do { \
        extern U8 g_log_module_level[]; \
        if ((level) <= g_log_module_level[mod]) { \
            log_encode_write((level), ##__VA_ARGS__); \
        } \
    } while(0)
```

------
