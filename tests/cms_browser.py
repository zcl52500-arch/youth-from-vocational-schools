from playwright.sync_api import sync_playwright
from PIL import Image
import tempfile, pathlib, json, os, base64
with tempfile.TemporaryDirectory() as td:
    f=pathlib.Path(td)/"sample.png"
    Image.new("RGB",(640,400),(0,124,195)).save(f)
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH","/usr/bin/chromium"),args=["--no-sandbox"])
        page=browser.new_page(viewport={"width":1440,"height":1000})
        errors=[]
        page.on("pageerror",lambda e:errors.append(str(e)))
        def mock_api(route):
            url=route.request.url
            data={"id":234515070,"login":"zcl52500-arch"} if url.endswith("/user") else {"encoding":"base64","content":base64.b64encode(json.dumps({"version":1,"owner":{"id":234515070},"editors":[]}).encode()).decode()} if "/contents/admin/access.json" in url else {"full_name":"zcl52500-arch/youth-from-vocational-schools","owner":{"id":234515070},"permissions":{"push":True,"admin":True}}
            route.fulfill(status=200,content_type="application/json",body=json.dumps(data),headers={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization,x-github-api-version,accept"})
        page.route("https://api.github.com/**",mock_api)
        page.goto("http://127.0.0.1:8765/admin/")
        assert not page.locator("#workspace").is_visible()
        page.locator("#login-token").fill("test-only")
        page.get_by_role("button",name="验证身份并登录").click()
        page.get_by_text("戏剧社团", exact=False).first.wait_for()
        page.get_by_role("button",name="＋ 新建").click()
        page.get_by_label("标题 / 名称").fill("浏览器测试稿")
        page.get_by_role("button",name="＋ 正文").click()
        page.locator(".block textarea").fill("一段原始文本")
        page.get_by_role("button",name="＋ 图片组合").click()
        page.get_by_role("button",name="上传图片",exact=True).click()
        page.locator("dialog input[type=file]").set_input_files(str(f))
        page.get_by_label("共同来源 / 授权说明").fill("测试用原创色块")
        page.get_by_label("这些图片均已得到公开授权").check()
        page.get_by_role("button",name="加入素材库").click()
        page.locator("dialog").wait_for(state="hidden")
        assert page.locator(".photo-strip img").count()==1
        page.get_by_label("图片组合方式").select_option("carousel")
        page.get_by_role("button",name="预览",exact=True).click()
        assert page.locator(".preview-gallery.carousel img").count()==1
        page.get_by_label("关闭").click()
        page.get_by_label("来源与授权说明").fill("测试资料")
        page.get_by_label("确认已获得适合公开展示的授权").check()
        page.get_by_label("列入下一次公开发布").check()
        page.get_by_role("button",name="审核发布",exact=True).click()
        page.get_by_text("审核发布 · 不直接改主分支").wait_for()
        assert "浏览器测试稿" in page.locator("dialog").inner_text()
        page.get_by_label("关闭").click()
        page.get_by_text("已保存到此浏览器").wait_for()
        page.reload()
        page.locator("#login-token").fill("test-only")
        page.get_by_role("button",name="验证身份并登录").click()
        page.get_by_role("button",name="浏览器测试稿",exact=False).click()
        assert page.locator(".photo-strip img").count()==1
        assert page.get_by_label("图片组合方式").input_value()=="carousel"
        page.screenshot(path="/tmp/hope-cms.png",full_page=True)
        page.goto("http://127.0.0.1:8765/")
        page.get_by_text("我们一起",exact=False).first.wait_for()
        assert page.get_by_role("link",name="档案管理").count()==0
        assert not errors,errors
        print("PASS: upload, compression, gallery layout, preview, authorization, review, local reload, existing home")
        browser.close()
