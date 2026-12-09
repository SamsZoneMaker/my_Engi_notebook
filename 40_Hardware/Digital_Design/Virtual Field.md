---
type: knowledge
created: 2026-12-07
tags:
  - topic/digital-design
---
> [!abstract] 要点
> 按 MPRO 的设计规则，Virtual Field（虚拟字段）是映射到未充分利用的后备寄存器（实际是一块 Memory）上的标签，用于提高编程灵活性，是 SoC 与 MFSM 之间沟通的桥梁。验证侧通过 UVM 的寄存器模型（RAL）访问它，背景见 [[UVM·验证体系]]。

## 核心思想

在真实的 Memory（RAM）上建立一层逻辑字段抽象，让验证环境能像访问普通硬件寄存器一样访问这些字段。需要区分两个概念：

| 概念 | 普通 Register Field | Virtual Field |
| --- | --- | --- |
| 物理实现 | 通常对应实际硬件寄存器 | 逻辑映射到 Memory |
| 存储位置 | 专用寄存器或触发器 | RAM / Memory |
| 字段定义 | 硬件寄存器定义 | 软件与硬件约定 |
| 访问方式 | 寄存器读写 | 通过 Memory 访问实现 |
| 是否有独立物理寄存器 | 有 | 没有 |

## SoC 中的例子

假设芯片内部有一块 RAM：

![[VirtualFields_soc例子.png]]

硬件实际上只有一块 RAM，并没有真的制造一个叫 Virtual Register A 的寄存器。UVM 通过 RAL 建立逻辑映射，使验证人员可以按字段的方式进行读写。
