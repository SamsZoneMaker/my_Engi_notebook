---
type: knowledge
project: CICD
created: 2026-11-19
tags:
  - topic/development-tools
task:
  - "[[Taishan_fw·CICD]]"
---
> [!abstract] 核心结论
> oDSP 固件共享 CI/CD 框架（`fw_tools/cicd`）的整体设计和代码结构：产品仓库只写配置和钩子，共享引擎统一负责检查、编译、烧录和通知。搭建过程见 [[CICD·搭建与使用]]，问题记录见 [[CICD·开发问题与疑问]]。

## CI/CD 框架
```mermaid
flowchart LR
    A["产品仓库<br/>taishan_fw / mcu_fw"] -->|"只写配置和钩子"| B["共享引擎<br/>fw_tools/cicd"]
    B --> C["统一任务<br/>doctor/codecheck/build/board/notify"]
    C --> D["统一产物<br/>outdir/cicd/*"]
    C --> E["统一质量门槛<br/>baseline + exit 10"]
    C --> F["统一通知<br/>n8n webhook"]
```
这套框架不做 release 和部署，只负责交付前的测试。

## 代码框架

oDSP 的 CI/CD 开发完成后作为子模块供各项目使用，子模块结构如下：

``` text
cicd/
├── bin
│   └── run.sh
├── board
│   └── restore_build_submodules.sh
├── CHANGELOG.md
├── codecheck
│   ├── compdb.py
│   ├── server
│   │   ├── backup.sh
│   │   ├── configure.py
│   │   ├── deploy.sh
│   │   ├── restore.sh
│   │   ├── set_permissions.py
│   │   └── status.sh
│   └── skipfile.template
├── docs
│   ├── architecture.md
│   ├── issue-retrospective.md
│   ├── project-onboarding.md
│   ├── runner.md
│   └── walkthrough.md
├── lib
│   ├── common.sh
│   ├── config.sh
│   ├── fw_metadata.py
│   ├── log.py
│   └── notify.py
├── README.md
├── tasks
│   ├── board.sh
│   ├── build.sh
│   ├── codecheck.sh
│   ├── doctor.sh
│   ├── notify.sh
│   └── submodules.sh
├── templates
│   ├── features.md
│   ├── gitlab-ci
│   │   ├── base.yml
│   │   ├── board.yml
│   │   ├── build.yml
│   │   └── codecheck.yml
│   └── project
│       ├── bootstrap.sh
│       ├── build
│       │   └── configs
│       │       ├── boot.build_config.in
│       │       └── main.build_config.in
│       ├── codecheck
│       │   ├── andes_csr_compat.h
│       │   └── build_for_log.sh.example
│       ├── product.env.example
│       └── run.sh
├── tests
│   ├── run.sh
│   ├── test_build.sh
│   ├── test_codecheck.sh
│   ├── test_compdb.py
│   ├── test_doctor.sh
│   ├── test_firmware_metadata.py
│   └── test_notify.py
└── VERSION
```

从目录名看，分层大致是这样：
- `lib/` 放公共库，`tasks/` 放具体任务，`bin/run.sh` 是入口。
- `tasks/` 里的任务对应你项目的四个目标：静态检查（codecheck）、编译（build）、烧录（board）、通知（notify）。另外有 submodules 和 doctor（环境自检）。
- `codecheck/server/` 是 CodeChecker 服务端的部署和运维脚本。
- `templates/` 是给各产品仓库复制用的模板：GitLab CI yml、bootstrap.sh、run.sh、build config 等。
- `tests/` 是这套 CI 框架自己的测试。

---

## Code Analysis

### templates

#### project
这个文件夹下的文件正常应该放在项目本地，而不是共享子模块里；这里只是提供一些可以复制过去的通用模板。

##### bootstrap.sh

按照设计理念，产品仓库里只放一个很薄的 bootstrap。真正的 CI 逻辑（上面的 `lib/`、`tasks/`）在共享仓库里，通过 submodule 挂在 `utility/fw_tools`。这就带来先有鸡还是先有蛋的问题：要用共享脚本，必须先把它 clone 下来，而 clone 它本身就需要认证。所以开头注释写明，bootstrap 不能 `source` 共享模块里的任何东西，因为此时模块还没检出。

```shell
#!/usr/bin/env bash
# CICD_BOOTSTRAP_VERSION=1
# 产品仓库自带的引导脚本（由产品仓库维护，从 templates/project/ 复制而来）。
# 注意：这里不能 source 共享模块里的任何文件，
# 因为此时共享模块（submodule）还没有被检出，这个脚本的任务就是把它拉下来。
set -euo pipefail   # 出错即退出 / 未定义变量报错 / 管道中任一环节失败即失败

# ---------------------------------------------------------------
# 定位仓库根目录
# ---------------------------------------------------------------
# 脚本位于仓库的某个子目录下，上一级就是仓库根目录
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$ROOT"

# 共享 CI/CD 模块挂载的 submodule 路径，可用环境变量覆盖
SUBMODULE_PATH="${CICD_FW_TOOLS_SUBMODULE:-utility/fw_tools}"

# ---------------------------------------------------------------
# GitLab CI 环境下：用 job token 代替 SSH key 认证
# （CI_JOB_TOKEN 只在 CI 里由 GitLab 自动注入，本地开发时跳过此段）
# ---------------------------------------------------------------
if [[ -n "${CI_JOB_TOKEN:-}" ]]; then
    url="${CI_SERVER_URL:-}"     # 例如 https://gitlab.example.com
    host="${CI_SERVER_HOST:-}"   # 例如 gitlab.example.com
    # 两个变量缺一不可，缺失说明 runner 环境异常，直接报错退出
    [[ -n "$url" && -n "$host" ]] || {
        echo "ERROR: CI_JOB_TOKEN is set but CI_SERVER_URL/CI_SERVER_HOST are missing" >&2
        exit 1
    }

    # 创建临时 gitconfig 存放带 token 的配置，脚本退出时自动删除，
    # 这样 token 不会残留在磁盘或仓库的 .git/config 里
    cfg=$(mktemp "${TMPDIR:-/tmp}/cicd-bootstrap-gitconfig.XXXXXX")
    trap 'rm -f -- "$cfg"' EXIT   # 单引号：到退出时才展开 $cfg

    # 把 runner 原有的全局 git 配置 include 进来，
    # 否则后面覆盖 GIT_CONFIG_GLOBAL 会丢失代理、safe.directory 等设置
    if [[ -n "${GIT_CONFIG_GLOBAL:-}" && -f "$GIT_CONFIG_GLOBAL" ]]; then
        git config --file "$cfg" --add include.path "$GIT_CONFIG_GLOBAL"
    else
        # 没有显式指定时，include 默认的两个位置（不存在也无所谓）
        git config --file "$cfg" --add include.path "${XDG_CONFIG_HOME:-$HOME/.config}/git/config" || true
        git config --file "$cfg" --add include.path "$HOME/.gitconfig" || true
    fi

    # 拼出带 token 的 HTTP 地址：https://gitlab-ci-token:<token>@<host>/
    #   ${url%%://*}  取协议部分（https）
    #   ${url#*://}   取协议之后的主机部分
    http="${url%%://*}://gitlab-ci-token:${CI_JOB_TOKEN}@${url#*://}/"

    # URL 改写：.gitmodules 里通常写的是 SSH 地址，
    # 这里在 git 内部把它们替换成上面的 HTTP+token 地址，
    # 这样同一份仓库配置在本地（SSH）和 CI（token）下都能用
    git config --file "$cfg" --add "url.${http}.insteadOf" "git@${host}:"
    git config --file "$cfg" --add "url.${http}.insteadOf" "ssh://git@${host}/"

    # 让后续所有 git 命令都使用这份临时配置
    export GIT_CONFIG_GLOBAL="$cfg"
    # 认证失败时直接报错，避免 CI 任务卡在等待输入账号密码
    export GIT_TERMINAL_PROMPT=0
fi

# ---------------------------------------------------------------
# 拉取共享模块
# ---------------------------------------------------------------
# 先把 .gitmodules 中的 URL 同步到 .git/config
git submodule sync --recursive
# 只初始化共享模块这一个 submodule，其他体量较大的固件 submodule 之后按需恢复
git submodule update --init --recursive "$SUBMODULE_PATH"

```
