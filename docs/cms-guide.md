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

**多人协作功能更新后，需先完成下面的正式保护验收；不能仅凭 CMS 登录成功判定 GitHub 分支已安全。**

## 两级权限及审核中心（本次更新）

- 管理员登录后，顶部出现「人员与权限」「审核管理」。普通编辑者看不到人员管理，只能提交公开档案申请并查看自己的申请记录。
- 「审核管理」按待审核、已发布（已经合并）、已关闭/退回分类；最多读取最近 1000 条命中目标分支的 PR。审核详情展示档案变更摘要、每个文件及差异、图片预览和 GitHub 原始链接。确认公开许可和差异后，管理员可以直接合并，或填写公开的退回原因并关闭申请。退回后编辑者保留自己的本地工作，重新提交新 PR。
- CMS 合并之前重新验证所有者身份、当前授权、申请提交 SHA、main SHA、变更文件目录及数据合法性。非 CMS 申请、新增以外的媒体文件操作、代码文件修改、过期基线或作者未获授权的申请不能在后台合并，需人工核查。若多个审核申请同时存在，先合并一份，其他基于旧 main 的申请应当退回、同步、重新提交。管理员自己提交的申请也可以自行审核，不强制由第二人通过。GitHub 合并成功不等于 Pages 已完成部署。
- 「人员与权限」可以查询 GitHub 用户名并验证其数字 ID、已接受的普通 write 协作者权限，创建授权或取消授权的专用 PR；管理员审核合并授权 PR 后名单才生效。增员之前必须检查主分支规则已生效，并确认绕过者仅有 Repository admin。取消授权时应先在 GitHub Settings → Collaborators 移除真实仓库权限，再合并名单更新；只删除名单不是撤销仓库权限。初始名单依旧为空。
- 在 GitHub 仓库 Settings → Rules → Rulesets，可创建 active 的 branch ruleset，目标仅 main，选择 Restrict updates / Restrict deletions / Block force pushes，绕过名单只允许 Repository admin，方式为 For pull requests only。保留现有其他规则。建议先在 GitHub 界面配置；CMS 也提供独立的「创建并核验规则」入口，需所有者一次性创建限定此仓库的细粒度令牌（Administration read/write、Contents read、Metadata read）。此令牌不保存在会话之外，使用后应从 GitHub 撤销。若同名已有规则不同，不覆盖。正式规则尚未在本次开发中启用。
- 普通编辑者作为个人仓库的外部协作者，GitHub 目前不支持 fine-grained PAT 对此仓库写入；可使用专用 GitHub 协作账号创建短期 classic PAT，仅选择 public_repo，但该授权涵盖此账号有权访问的全部公开仓库，而非仅此站点。不要共享管理员令牌。如无法接受这一风险，暂不开放多人编辑，改为未来独立认证后端或组织仓库方案。
- 真实多账号安全验收：先用管理员配置规则，在 GitHub 检查绕过名单、Pages 发布源 main；使用一个明确获授权的普通协作账号验证可以创建审核 PR、无法直推 main、无法合并 PR、撤销真实仓库权限及名单后无法写入和登录。未通过上述测试前，禁止邀请其他日常编辑者。本地模拟测试并不能代替真实的 GitHub 安全测试。
- 运行 `node --test tests/*.test.mjs`。现有与新权限、规则、审核、合并安全测试共 26 项通过。当前执行环境没有可运行的 Chromium 二进制，无法执行真实浏览器交互回归；管理员实际令牌发布和规则设置待部署后实测。
