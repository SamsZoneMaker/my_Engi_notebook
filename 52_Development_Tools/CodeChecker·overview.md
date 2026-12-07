---
created: 2026-11-16
tags:
  - type/knowledge
  - topic/tools
---
> [!abstract] 核心结论
> oDSP项目中构建cicd用到了CodeChecker工具，用做静态代码分析，该笔记从入门角度记录该工具以及使用方法


# What is CodeChecker?

github link: https://github.com/Ericsson/codechecker
CodeChecker 是由Ericsson开源的一套 C/C++静态分析平台。但其本身不是一个分析器，它将几个现有的分析器整合起来做平台化，统一负责运行、收集结果、去重、过滤、展示。

它主要做的三件事：
1. **抓取编译流程**：用 `CodeChecker log` 去包住构建命令 (`make`)，通过 LD_PRELOAD 拦截每一次的编译器调用，生成compile_commands.json。这样分析器就能用和真是编译完全一致的宏定义、include路径和编译选项
2. **调用后端分析器**：默认使用 Clang Static Analyzer（路径敏感的符号执行，能找空指针解引用、内存泄漏、use-after-free、未初始化变量等问题）和 clang-tidy（规则或风格类检查，包括 CERT、bugprone 等）。也支持 Cppcheck、GCC 的 `-fanalyzer`，以及 Infer 等
3. **管理结果**：可以生成静态 HTML 报告，也可以把结果存进它自带的 Web 服务器。服务器支持对比两次运行的结果（只看新引入的 bug）、标记误报或抑制、按 checker 或严重程度筛选。这些功能比较适合接 CI

它相当于"带构建拦截和结果管理的 clang-tidy + scan-build 升级版"。如果你只想偶尔扫一下，直接用 scan-build make 更轻量；如果想长期跟踪、在 CI 里只报新问题，CodeChecker 更合适。

---


# Feature

- **离线环境**：整套工具可以完全离线运行，Web 服务器也是可选的，只生成 HTML 报告就够用

## 交叉编译
用在嵌入式平台上通常需要交叉编译，这种环境中需要注意：
- **交叉编译器**：分析时其实是 clang 在解析代码，而你的构建用的是 riscv gcc 之类的工具链。CodeChecker 会去查询 gcc 的隐式 include 路径和 target 信息，但要先用 `--compiler-info-file` 或环境变量 `CC_LOGGER_GCC_LIKE` 告诉 logger 你的编译器名字，否则它可能抓不到编译命令。
- **不认识的 gcc 专有 flag**：clang 遇到会报错，可以用 `--analyzer-config` 或 skip 文件过滤掉，或者在分析时去掉这些 flag。
- **内联汇编、寄存器宏、`volatile` MMIO 访问**：这类代码容易产生误报或者分析不到，需要配合 skip 文件和抑制注释（`// codechecker_suppress [checker] reason`）来管理。



---

# 分析器

CodeChecker本质上是一个工具的集中平台，底下工作的是分析器，常见的分析器有：（大部分 CodeChecker 都能接入）

|工具|原理 / 特点|适合你的点|
|---|---|---|
|**Clang Static Analyzer** (`scan-build`)|路径敏感的符号执行，误报相对少|CodeChecker 默认后端；也可以不装 CodeChecker，直接用 `scan-build make`|
|**clang-tidy**|基于 AST 的规则检查，有几百条 checker（bugprone、cert、readability 等）|和你在用的 clangd 是同一套底层，规则可以直接写进 `.clang-tidy` 配置，编辑器里实时提示|
|**Cppcheck**|不依赖编译器，自己解析代码，对非标准语法容忍度高|很适合嵌入式。交叉编译、奇怪的编译器扩展都不怕，单个二进制，离线装起来最容易。自带 MISRA 插件（需要你自己提供规则文本）|
|**GCC `-fanalyzer`**|GCC 10+ 内置的静态分析，对 C 的支持比 C++ 好|不用装任何新东西，编译时加一个 flag 就行。注意你的 RISC-V 交叉工具链版本要够新|
|**Infer** (Meta)|基于分离逻辑，擅长空指针、资源泄漏、并发问题|对大型项目做增量分析快，但安装比较重|
|**Frama-C**|形式化验证框架，可以用 ACSL 注释写规格，证明某些属性永远成立|适合 boot ROM 这种关键代码做深度验证，学习成本高|
|**IKOS** (NASA)|抽象解释，目标是证明不存在运行时错误（溢出、越界等）|思路接近商业的 Polyspace，但维护活跃度一般|
|**Semgrep** (社区版)|模式匹配，规则写起来像代码本身|适合写团队自定义规则，比如"禁止在中断里调用某某函数"。深度分析能力弱|
|**Flawfinder**|简单的危险函数扫描（`strcpy`、`sprintf` 之类）|快速粗扫，误报多|


## 类似平台

类似CodeChecker的静态代码管理平台（ CodeChecker 同类）

- **SonarQube**：业界最常见的代码质量平台，Web 界面、趋势统计、质量门禁都很成熟。C/C++ 分析在免费版和付费版之间的支持差异比较大，部署前要先查清楚你要用的版本具体支持什么。可以完全离线部署。
- **DefectDojo**：偏安全漏洞管理，能导入几十种工具的报告，包括 SARIF 格式。
- **SARIF 生态**：SARIF 是静态分析结果的标准格式，CodeChecker、clang、Cppcheck、GCC 都能输出。只要输出 SARIF，就能用 VSCode 的 SARIF Viewer 插件直接在编辑器里看结果，不需要搭服务器，离线很方便。

**商业工具（公司层面商用工具）**

- **Coverity** (Synopsys/Black Duck)：业界标杆之一，误报控制做得好，大厂用得多。
- **Klocwork**、**Helix QAC** (Perforce)：在汽车、嵌入式领域常见，MISRA / AUTOSAR 合规检查做得强。
- **Polyspace** (MathWorks)：用抽象解释"证明"代码没有运行时错误，在航空和汽车功能安全认证（ISO 26262、DO-178C）里用得多。
- **Astrée**：思路类似 Polyspace，在航空领域很有名。
- **PC-lint Plus**：老牌 lint，嵌入式圈子里用户很多，MISRA 支持好。
- **CodeQL** (GitHub)：把代码当数据库来写查询，非常强大。但商业闭源项目使用需要 GitHub Advanced Security 授权，免费只限开源项目和学术研究。



# 示例与实践


# 问题与思考


# 相关笔记 Relation

- [[ ]]

# 来源 Reference