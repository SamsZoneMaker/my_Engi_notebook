---
type: knowledge
project: Songshan
---
> [!abstract] 核心结论
> Baikal 是用于芯片架构相关工作的内部编译服务器。

baikal（贝加尔湖）是 arch 专用的一台编译服务器（compilation server），位置在珠海 IT 机房红区

，其型号为 h3c UniServer R4950，是红区内开发专用的编译方式。

## Baikal 登入方法

1. 在红区内使用 SSH 连接工具，可以使用 sshfs、winfsp 或 MobaXterm，这些工具可以在红区内的共享目录找到
```
\\wisewave.local\fs\rd\Engineering\Firmware\Eevelopment Environment\tools
```

2. 由于 sshfs 和 winfsp 均需要管理员安装（有需要可以找 Bruce），以下以 MobaXterm 为例记录登入方法
   - 点击软件内的 “Session” → “SSH”
   - 在 Remote host 中填入`10.1.3.228`，这是在 linux 中登入 baikal 的 ip 地址；后勾选 Specify Username 并填入 OA 账号，其他设置无需更改，点击 “OK”
   - 进入指令行窗口输入 OA 账号密码
   - 首次登入会要求设置 master password，此密码为高级密码，当登入密码忘记时可以使用改高级密码重置

## 首次登入后的操作

分别执行下述指令

```
cd
mkdir .vnc
cp /arch/all/.bashrc .
cp /arch/all/.profile .
cp /arch/all/xstartup .vnc/
```

其中/arch 下的共享目录为

```
1. /arch/all
	arch team共享
2. /arch/artemis
	artemis项目共享
3. /arch/mutant
	mutant项目共享
4. /arch/phoenix
	phoenix项目共享
5. /arch/songshan
	songshan项目共享
```
