---
type: knowledge
created: 2026-12-07
tags:
  - topic/verification
---
> [!abstract] 要点
> **UVM（Universal Verification Methodology，通用验证方法学）** 是芯片设计验证领域的一套标准化方法论，用于验证数字芯片（ASIC / SoC / IP）的功能是否符合设计规格。UVM 的寄存器模型（RAL）中的一个具体概念见 [[Virtual Field]]。

## UVM 是什么

RTL 设计人员负责把芯片设计出来；UVM 验证人员负责构建一套自动化验证环境，尽可能证明设计在各种输入、状态和异常情况下都能正确工作。

## 为什么需要 UVM

假设正在开发一颗 DSP SoC，芯片中有：

- RISC-V CPU
- DSP 运算单元
- SRAM
- DMA Controller
- PCIe / SerDes 接口
- 各种控制寄存器

设计人员完成 RTL 后，需要验证：

1. CPU 能否正确读写寄存器？
2. DMA 能否正确搬运数据？
3. SRAM 在不同读写时序下是否正常？
4. 多个模块同时访问总线时是否存在冲突？
5. 异常输入、复位、中断等场景是否被正确处理？

如果完全依靠人工逐项编写测试程序，不仅工作量大，而且很难覆盖所有情况。

## UVM 验证体系的整体架构

（待补充）

## 参考

- <https://verificationacademy.com/>
