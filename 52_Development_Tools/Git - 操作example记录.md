---
created: 2026-11-17
tags:
  - type/knowledge
---

# Case 1


>[!example]
背景是远端三个git仓库：taishan 、fw_tools、sanity_test_sf  
taishan在用的分支是d_main，fw_tool现有分支main，sanity_test_sf是测试仓库 现在有main songshan1 taishan分支。  
我现在在sanity_test_sf开发cicd，我把taishan的d_main拉取过来sanity_test_sf仓库新建了分支taishan。现在我要把模块区分开，把现在开发的差不多sanity_test_sf/taishan分支改名为 ts_cicd_dev 分支，然后从taishan/d_main分支再拉取一个最新的taishan_fw分支过来，并把该在sanity_test_sf仓库的分支命名为taishan1，我要用这个分支的原生taishan_fw代码做调试。  
在fw_tools中新建一个分支cicd。后续我要把cicd的公共内容划过去。  
这整个过程都只是从taishan仓库拉取，不合入任何内容至taishan仓库


```
# Step 1：确认当前本地仓库对应的远程目录
git remote -v
git branch -vv
git branch --show-current

# step2: 更改本地分支名
git branch -m ts_cicd_dev
# step2.5: 更改远程分支名
git push -u origin ts_cicd_dev




```





