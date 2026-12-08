---
created: 2026-12-08
tags:
  - type/knowledge
---
> [!abstract] Core
> 解析 Source Code

# serdes

## ww_driver_rt.c

### pmd_write_field
```c
int pmd_write_field(mss_access_t *mss, uint32_t addr, uint32_t fld_mask, uint32_t fld_offset, uint32_t wval)
{
#ifdef WW_TASK_MSS_ENABLE
    mss_access_t *_mss;
    if (mss->phy_offset == HOST_PMA_BASE) {
        _mss = ww_slice_task_mss(side: WW_RT_HOST);
    } else {
        _mss = ww_slice_task_mss(side: WW_RT_LINE);
    }

    uint32_t final_addr;

    if (addr < LANE_OFFSET) {
        final_addr = addr + _mss->phy_offset;
    } else if (_mss->lane_offset == LANE_BROADCAST) {
        final_addr = addr + _mss->lane_offset - LANE_OFFSET + _mss->phy_offset;
    } else {
        final_addr = addr + _mss->lane_offset + _mss->phy_offset;
    }

    WW_LOG_REG("[pmd_write_field]: Writing addr: 0x%08X, mask: 0x%08X, value: 0x%08X\n", final_addr, fld_mask, wval);

    WRITE_CSR_FIELD_OFFSET(final_addr, fld_mask, fld_offset, wval);
#else
    uint32_t final_addr;
    //uint32_t reg_read;

    if (addr < LANE_OFFSET) {
        final_addr = addr + mss->phy_offset;
    } else if (mss->lane_offset == LANE_BROADCAST) {
        final_addr = addr + mss->lane_offset - LANE_OFFSET + mss->phy_offset;
    } else {
        final_addr = addr + mss->lane_offset + mss->phy_offset;
    }

    WW_LOG_REG("[pmd_write_field]: Writing addr: 0x%08X, mask: 0x%08X, value: 0x%08X\n", final_addr, fld_mask, wval);

    WRITE_CSR_FIELD_OFFSET(final_addr, fld_mask, fld_offset, wval);

    //wval = wval << fld_offset;
    //reg_read = READ_CSR(final_addr);
    //wval = (wval & fld_mask) | (reg_read & ~fld_mask);
    //WRITE_CSR(final_addr, wval);

#endif
    return WW_ERR_CODE_NONE;
}
```[cite: 10]

注：第 287、289 行的 `side: WW_RT_HOST` / `side: WW_RT_LINE` 在原图中为带冒号的参数标注样式，如用于标准 C 编译需按实际宏或函数签名调整[cite: 10]。
```

**作用**：把 PMD 寄存器的“相对地址”换算成总线上的绝对地址，然后按 mask/offset 只改其中一个字段（读-改-写）

**参数**
- `mss`：描述当前要访问哪个 PHY（`phy_offset`，即 HOST 或 LINE 的基址）和哪条 lane（`lane_offset`）
- `addr`：寄存器在 PMA 内部的偏移
- `fld_mask` / `fld_offset` / `wval`：字段掩码、字段起始位、要写的值

**step1  选 mss（只在 `WW_TASK_MSS_ENABLE` 时）**  
宏打开时，函数**不直接用传进来的 mss**，只拿它的 `phy_offset` 判断是 HOST 还是 LINE，然后换成当前任务自己的那份：`ww_slice_task_mss(WW_RT_HOST/LINE)`。也就是说，实际用哪条 lane 由“当前任务的 mss”决定，而不是调用方传的那个。宏关掉时（`#else` 分支），直接用传入的 mss，其余逻辑完全一样。

**step2   算地址，分三种情况**

1. `addr < LANE_OFFSET`：公共（CMN）寄存器，不分 lane，`final = addr + phy_offset`
2. `lane_offset == LANE_BROADCAST`：广播写，`final = addr + LANE_BROADCAST - LANE_OFFSET + phy_offset`，相当于映射到一个硬件广播窗口，一次写所有 lane
3. 其他：单 lane，`final = addr + lane_offset + phy_offset`

**step3  写字段**  
打一条 `WW_LOG_REG` 日志，然后调用 `WRITE_CSR_FIELD_OFFSET` 完成读-改-写。下面注释掉的 4 行就是它原来手写的实现：`(wval << off) & mask | (old & ~mask)`。




# 来源 Reference