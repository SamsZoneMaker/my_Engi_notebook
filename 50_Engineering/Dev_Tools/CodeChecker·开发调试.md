---
type: knowledge
created: 2026-12-01
tags:
  - topic/development-tools
task:
  - "[[mcu_fw cicd]]"
  - "[[Taishan_fw·CICD]]"
---
> [!abstract] Core
> 记录 CodeChecker 开发调试过程中遇到的问题和解决办法。工具介绍见 [[CodeChecker·overview]]。

## 命令行常用指令

```shell
# 规定好所使用的cc路径
CC=/home/fw/codechecker-6.29.3/bin/CodeChecker

# 规定CodeChecker 服务端的地址，本机+端口
URL=http://127.0.0.1:8001

# 定义 ccadm 指令，用于执行一些管理员权限的操作 
ccadm() { CC_PASS_FILE=~/codechecker/handoff/admin-credentials.json CC_SESSION_FILE=$(mktemp) "$CC" "$@"; }

```

## Case 1：删除产品下的 run

**背景**

调试阶段上传过一些测试分支到 CodeChecker 服务器。如图所示，一个产品（product）下可能有多个 run，现在要删除其中某一个：

![[CodeChecker_product_names.png]]

**遇到的问题**

CodeChecker 网页端有删除按钮，但尝试后不仅没有删除成功，还导致 CodeChecker 所在的服务器卡死，只能重启解决。

**原因分析**

网页端运行在 CI/CD 的 Linux 服务器（虚拟机）上，受限于主机性能，批量或耗内存的操作容易让虚拟机卡死，用命令行处理更稳妥。

**解决方法**

尽量不在网页端操作，能用命令行就用命令行（其他产品把 `taishan` 换成对应名字）：

```shell
# 查看 taishan 这个products 下面有哪些run
ccadm cmd runs --url $URL/taishan

# 删除某个指定的run
ccadm cmd del -n <run名> --url $URL/taishan
# 删除完成后，可用上一条指令确认当前 runs 的状态

```

## Case 2：删除 product

作为 Case 1 的补充：除了删除 run，需要删除整个 product 时，按下面执行。

**方法**

```shell
# 确认现在 products 的 endpoint 名
ccadm cmd products list --url $URL

# 删除 `products`
ccadm cmd products del <endpoint> --url $URL

======== 删除数据库文件 ======
# products del 不会删除产品的数据，数据库还会残留，通常以 endpoint 为名
ls -lh ~/codechecker/workspace/  
# config.sqlite      ← 服务器配置（账号、产品列表），绝对不能动  
# taishan.sqlite     ← 产品的数据库  
mkdir -p ~/codechecker/backup/removed  
mv ~/codechecker/workspace/taishan.sqlite ~/codechecker/backup/removed/   # 先移走，确认没问题再删除
```

**按目的选择做法**

|目的|做法|
|---|---|
|这个产品以后不用了（比如测试用的产品）|删除产品，再把数据库文件移走|
|**只想清空产品里的所有 run，产品继续用**（比如上线时清掉 taishan 的旧 run）|删除产品，移走数据库文件，再用 `deploy.sh` 重新建一个同名产品|

第二种情况比一个一个删除 run 快得多，也不会卡死虚拟机。删除 run 要在数据库里逐条清理报告；删除产品加移走文件，基本上是瞬间完成的。重新建产品的命令：

```bash
CODECHECKER_BIN=$CC bash <fw_tools路径>/cicd_framework/codecheck/server/deploy.sh \
    --force --mode user --product taishan
```

`deploy.sh` 会重新创建产品，并重新给 `gitlab-runner` 授予上传权限。产品名不变，所以 CI 的 GitLab 变量不用改。
