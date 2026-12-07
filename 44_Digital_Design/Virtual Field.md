---
created: 2026-12-07
tags:
  - type/knowledge
---
> [!abstract] Core
> 用一两句话写下这篇笔记最重要的结论。


# UVM 验证体系
**UVM（Universal Verification Methodology，通用验证方法学）** 是芯片设计验证领域的一套标准化验证方法论，主要用于验证数字芯片（ASIC / SoC / IP）的功能是否符合设计规格。

简单来说，RTL 设计人员负责把芯片设计出来，UVM 验证人员负责构建一套自动化验证环境，尽可能证明芯片设计在各种输入、状态和异常情况下都能正确工作。

## 为什么需要 UVM？
假设你们正在开发一颗 DSP SoC。

芯片中有：
- RISC-V CPU
- DSP 运算单元
- SRAM
- DMA Controller
- PCIe / SerDes 接口
- 各种控制寄存器

设计人员完成 RTL 后，需要验证：
1. CPU 能否正确读写寄存器？
2. DMA 是否能正确搬运数据？
3. SRAM 在不同读写时序下是否正常？
4. 多个模块同时访问总线时是否存在冲突？
5. 异常输入、复位、中断等场景是否正确处理？

如果完全依靠人工编写测试程序，逐项测试，不仅工作量大，而且很难覆盖所有情况。

参考内容：
https://verificationacademy.com/

---

## UVM 验证体系的整体架构

# Virtual Field 是什么？
根据mpro的设计规则，Virtual Fields 是虚拟字段是映射到为充分利用的后备寄存器上的标签，用于增加编程的灵活性 （soc和mfsm的沟通桥梁）

## 核心思想
在真实的 Memory（RAM）上建立一个逻辑字段抽象，让验证环境能够像访问普通硬件寄存器一样访问这些字段。这里需要区分两个概念：

|概念|普通 Register Field|Virtual Field|
|---|---|---|
|物理实现|通常对应实际硬件寄存器|逻辑映射到 Memory|
|存储位置|专用寄存器或触发器|RAM / Memory|
|字段定义|硬件寄存器定义|软件与硬件约定|
|访问方式|寄存器读写|通过 Memory 访问实现|
|是否有独立物理寄存器|有|没有|

## 举个 SoC 的例子
假设芯片内部有一块 RAM：

![[VirtualFields_soc例子.png]]

也就是说，硬件实际上只有一块 RAM，并没有真的制造一个叫 Virtual Register A 的寄存器。

UVM 通过 RAL 建立逻辑映射，使验证人员可以按照字段的方式进行读写。




# 示例与实践


# 问题与思考


# 相关笔记 Relation

- [[ ]]

# 来源 Reference