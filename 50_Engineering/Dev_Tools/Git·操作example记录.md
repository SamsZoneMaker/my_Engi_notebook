---
type: knowledge
created: 2026-11-17
tags:
  - topic/development-tools
---
## Case 1：在测试仓库中重整 CI/CD 开发分支

> [!example] 背景
> 远端有三个 Git 仓库：`taishan`、`fw_tools`、`sanity_test_sf`。
>
> - `taishan` 在用的分支是 `d_main`；`fw_tools` 现有分支 `main`；`sanity_test_sf` 是测试仓库，现有 `main`、`songshan1`、`taishan` 分支。
> - 我在 `sanity_test_sf` 开发 CI/CD：把 `taishan` 的 `d_main` 拉到 `sanity_test_sf`，新建了分支 `taishan`。
>
> 现在要把模块分开：
>
> 1. 把开发得差不多的 `sanity_test_sf/taishan` 分支改名为 `ts_cicd_dev`；
> 2. 从 `taishan/d_main` 再拉一个最新的 taishan_fw 过来，在 `sanity_test_sf` 中命名为 `taishan1`，用它的原生 taishan_fw 代码做调试；
> 3. 在 `fw_tools` 中新建分支 `cicd`，后续把 CI/CD 的公共内容移过去。
>
> 整个过程只从 `taishan` 仓库拉取，不向 `taishan` 合入任何内容。

```bash
# Step 1：确认当前本地仓库对应的远程目录
git remote -v
git branch -vv
git branch --show-current

# step2: 更改本地分支名
git branch -m ts_cicd_dev
# step2.5: 更改远程分支名
git push -u origin ts_cicd_dev




```
