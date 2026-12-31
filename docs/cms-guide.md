# HOPE学堂数字档案 CMS · V2.1 兼容版

## 如何进入
审核并合并本开发分支、Pages 部署成功后，打开：
https://zcl52500-arch.github.io/youth-from-vocational-schools/admin/
公开站页脚不显示管理入口。直接访问管理地址只能看到登录界面；通过 GitHub 身份、主分支授权名单及仓库权限核验后才载入编辑界面。它仍是静态站点，不是服务器端私有应用；静态代码可以被下载，不应把前端登录当作保密机制。

## 日常工作
1. 打开后台，输入自己的 GitHub 令牌，核验成功后读取现行公开 JSON；以后自动恢复本浏览器、该 GitHub 账号名下的本地工作。左侧选择文章、人物、项目、历史事件、媒体或文献。
2. 新建记录，填写标题、摘要、栏目、实际发生年份、出处等。正文可依次插入正文、小标题、引语、图片块。每块可向上/向下移动或删除。编辑旧正文块时才转换旧 body/groups 格式；不会主动重写历史文章。
3. 上传封面或创建图片块：批量选图、输入共同来源与授权；可以选择已有素材、调整顺序或移除关联。每张图的标题、日期、地点、说明、摄影者可在「图片素材」编辑。普通照片生成最长边1920px的 WebP 和最长边480px的缩略图，GIF保留原文件（4MB以内）；原始照片请另行备份。单张上传上限20MB。
4. 图片块支持单张、双图、三图、网格、图文混排、横向滑动相册；点击预览看本地效果。正式站详情支持点击放大，移动端列数会适配。后台预览用于核对内容，不是正式站像素级预览。
5. PDF 从文献资料表单上传（10MB内）；音视频建议填写公开 HTTPS 链接。
6. 关联人物、项目、事件、文献等；被关联记录必须授权并列入发布，避免正式站引用缺失。
7. 每条记录确认授权后，再勾选「列入下一次公开发布」。不准备公开的内容仍留本地。点击「审核发布」，检查变更和素材清单，确认公开范围。
8. 仓库所有者在 GitHub 创建短期 fine-grained PAT，限定本仓库，Contents 与 Pull requests 权限为 Read and write。令牌仅保存在页面会话内存中，刷新或退出即清除，不写入备份或数据文件。不要发给 AI、他人或粘贴进公开仓库。GitHub 对个人仓库外部协作者的 fine-grained PAT 写入存在限制；扩展至多人前优先考虑独立认证服务或 GitHub App，而不是共享管理员令牌。
9. 点击创建审核 PR，而非直接写 main。登录 GitHub 审核 PR 的文件差异并决定合并。合并后再查看 Pages 部署、对应栏目和详情。
10. 在后台点击「同步公开版」可保留未发布草稿并更新已发布数据；若同一记录同时发生不同修改，则停止同步提示冲突，需先备份、人工对照处理。
11. 「备份」导出私人工作区 JSON（包括照片字节、草稿、基线）。请存在受保护的位置；勿提交至公开仓库。「导入」会经确认替换当前本地工作。浏览器清理数据可能导致未备份草稿丢失。

## 内容安全
公开仓库的 PR 分支同样是公开的，只有经过授权的资料才可提交。图片本人身份、儿童隐私、访谈原稿等资料须进行独立授权审核。撤回仅停止页面显示，不能保证历史提交及附件从公开网络删除。图片通过重新编码生成 WebP，但不要将它当作可靠的隐私脱敏工具。原稿及授权凭证请在私人空间保管。不要共享授权码。

## 开发及测试
- 公开 JSON 内容与 V2.1 现有主题结构未修改。
- 新增 admin/；扩展 v2/model.mjs、v2/site.mjs、v2/site.css，保留旧文章的渲染回退；新增页脚管理入口。
- 本地启动：在仓库根目录执行 python -m http.server 8765，再打开 http://localhost:8765/admin/ 。
- 数据与模拟发布测试：node --test tests/cms.test.mjs
- 浏览器测试：先启动本地服务器，再执行 python tests/cms_browser.py（需要 Playwright、Pillow 及可运行 Chromium；可用 CHROMIUM_PATH 指定路径）。
- 当前自动化测试19项通过；浏览器在本次开发环境因 Chromium 二进制缺失未执行，真实 PAT 和正式 PR 内容发布尚未验证。合并前建议通过本地浏览器测试和实站授权验收。
- 后台使用 GitHub 身份验证与管理员批准名单；没有独立服务器端账户系统、云端私密草稿服务或多人实时协作功能。


## 权限管理（上线前必读）

- 初始仅授权仓库所有者 `zcl52500-arch`（GitHub 用户 ID 234515070）。`admin/access.json` 中 editors 默认为空。账号以 GitHub 不变的数字 ID 匹配，显示名或改名不会授予权限。
- 登录时通过 GitHub API 获取真实账号、仓库身份/权限和 main 的名单，缺失、失效、网络错误或拒绝均不载入编辑界面。每2分钟及页面重新可见时复核；创建审核 PR 前再次核对。
- 不同账号本地工作库隔离，但没有加密；共享设备上应使用不同浏览器用户或设备，敏感档案不得依赖浏览器中的前端权限实现保密。
- 目前只建议所有者自用。新增编辑者必须经所有者同意，核对账号数字 ID，修改 main 中 admin/access.json 的 editors 列表，授予合适的 GitHub 权限。撤权时同时删除名单、撤销仓库协作者权限，必要时撤销令牌并审核历史 PR。**不得让未经授权的账号持有仓库写权限。**
- 在新增任何协作者之前，所有者须开启覆盖 main 的有效 branch ruleset：Restrict updates、Restrict deletions、Block force pushes；绕过者只允许 Repository admin（当前所有者）。管理员以审核 PR 方式合并，其他人不能更新 main。后台对非所有者还会检查 main 的有效规则含 update、deletion、non_fast_forward；缺失任何一项则拒绝编辑者登录。但规则的绕过者名单仍需管理员核验；规则设置后用非管理员账号验证实际无法更新 main，再允许多人使用。GitHub Pages 保持从 main 发布。
- 授权名单位于公开仓库，只存公开 GitHub 账号标识，不包含密码、令牌或其他个人信息。没有服务器端认证的 GitHub Pages 无法禁止直接下载静态代码；真正的写入权限由 GitHub 后端执行。名单用于正常后台 UI 的准入，不能替代 GitHub 权限、规则集和审核。
- GitHub 对外部协作者使用 fine-grained PAT 有限制。暂不建议给普通伙伴授予宽范围 classic PAT；如需多人日常工作而不授予仓库写权，应另行搭建受保护的身份认证与素材/草稿接收服务（例如 GitHub App 后端），由服务端检查名单，所有者审核发布。此项尚未部署。
- 参考：[GitHub rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets)、[限制分支更新](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets#restrict-updates)、[访问令牌限制](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)。

**当前实际仓库状态（只读核对）：main 未受保护、rulesets 为空。尚未修改真实仓库设置或授权其他账号。**
