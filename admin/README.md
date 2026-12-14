# 管理后台

这里使用 RuoYi Vue 2（Vue 2 + Element UI）作为管理端，服务多个微信小程序。小程序运行时自动读取自己的微信 AppID，后端据此区分设备来源；`front/config.js` 中每个小程序只需配置自己的 `COMPANY_NAME`。管理端包含设备和合同列表，按小程序筛选，并可查看合同正文快照与签名。

## 启动

1. 按 `../backend/README.md` 配置 Express 的环境变量并启动后端。
2. 进入 `ruoyi-ui`，运行 `npm install`。
3. 开发时运行 `npm run dev`。开发代理会转发到 `http://localhost:3000`。
4. 发布时运行 `npm run build:prod`。将生成的 `dist` 放在该目录；Express 会在同一服务提供管理页面和 `/prod-api` API。

初始管理员用户名和密码由 `backend/.env` 中的 `ADMIN_USERNAME` 与 `ADMIN_PASSWORD` 决定。登录令牌有效期为 12 小时。

RuoYi Vue 2 前端基于 MIT 许可，许可文本见 `ruoyi-ui/THIRD_PARTY_LICENSE`。上游项目：[RuoYi-Vue](https://github.com/yangzongzhuan/RuoYi-Vue)。
