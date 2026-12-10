---
type: knowledge
project: CICD
created: 2026-11-10
task:
  - "[[Taishan_fw·CICD]]"
---
> [!abstract] 要点
> Taishan CI/CD 开发过程中遇到的问题（Case）和待弄清的疑问（Q&A）汇总。框架本身见 [[CICD·框架与代码解析]]。

## 问题记录

### Case 1：子模块在 CI 中 fetch 失败

**现象**：本地已跑通 `build.sh`，上传到 GitLab 后 CI 报错：

```text
fatal: Unable to fetch in submodule path 'sw/system/drivers/slice/capi'
```

**原因**：原脚本通过 `GIT_CONFIG_COUNT` 传递「SSH → HTTP + job token」的改写规则，但 Runner 使用的 **Git 2.34.1 在子模块 fetch 时会清掉这个变量**，导致重新走 SSH。

- `submodules PASS` 可能只用到了缓存提交，不能证明联网认证通过。
- 最后缺少 `build.env`，是编译未完成导致的结果，不是原因。

**修复**：

- 改用子进程共享的临时 Git 配置，退出时清理；
- 补上子模块操作失败时的明确退出检查；
- **原有 capi 跟随分支的策略保持不变。**

Bash 语法检查和离线回归均已通过，内网 fetch 仍需新流水线验证。

### Case 2

（待补充）

## 待弄清的问题

1. runner tag 的作用到底是什么？为什么我在 GitLab 上的配置也用到了它？
2. 花了不少功夫处理子模块，到底在做什么操作？我的理解是 `build.sh` 会拉取子模块的最新分支，那 CI 在 build 时直接拉不就可以了？为什么要单独拉取再 restore？
3. build config 是做什么用的？
4. 静态检查这一块，Songshan 和 Taishan 的区别我没有看明白。
5. CodeChecker 中「保留自建服务端的一键部署入口」是什么意思？
6. 上位机库现在每次都从源码构建 `libwapis` / `ccp_adapt` / `ts_mss_ftdi`，但这几个库不会经常改动。之所以这样做，是因为开发过程中没把 Linux 当上位机用过，导致出现过 wapis 运行不起来的问题。
7. Artifacts 实际上传到了哪里？如果在服务器上，会有历史残留吗？还是生成新的测试结果后就删除旧的？
8. 「check 阶段的 job 写了 `needs: []`，不等 build，可以直接开始。」但 stage 的定义不就是先 check 后 build 吗？本来就要等 check 完成才能开始 build 吧？
9. 「`resource_group: taishan_board`，同一时间只有一个 job 能用板子」——这是在哪里做的限制？按 job 加锁的设计又放在哪里？
10. `.gitattributes` 强制 LF 一定要加吗？像 Songshan 那样用 CRLF 换行会怎样？
11. Songshan 的 yml 里有下面这一行，Taishan 不用加吗？（虽然现在运行起来没有发现问题）

    ```bash
    pip3 install --user -r ./utility/cicd_test/requirements.txt -i http://10.1.2.227:8081/repository/aliyun-pypi/simple --trusted-host 10.1.2.227
    ```

12. CI 过程中产生的新文件，是不是只存在于跑 CI 的环境里？本地调试 `./build.sh` 也不会生成这些文件？
13. `codecheck --setup-server` 是本地脚本吗？实际做了哪些事情？
14. 烧录出问题后是否应该 retry？
15. 「需要时设 `CODECHECK_CONFIGS="main boot"`」——设了以后是多检查一个 boot 吗？多出来的部分是什么意思？
