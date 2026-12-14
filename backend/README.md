# Express API

## H5 合同手机号验证

H5 当前在签名并确认协议后进入手机号验证码页面，验证码通过后才保存合同。
`H5_CONTRACT_SMS_REQUIRED` 默认开启，本地配置为 `true`；修改后重启服务，
H5 刷新后会读取同一开关。仅显式设为 `false` 时允许临时直接提交。
小程序短信验证不受此开关影响。请按下方说明配置短信服务商，真实短信接收需要实际手机号验收。

## Alibaba Cloud SMS verification

For PNVS SMS authentication, set `SMS_PROVIDER=aliyun` in the backend environment.
Set `ALIYUN_ACCESS_KEY_ID`, `ALIYUN_ACCESS_KEY_SECRET`, `ALIYUN_SMS_SIGN_NAME`, and
`ALIYUN_SMS_TEMPLATE_CODE`. The RAM credential needs `dypns:SendSmsVerifyCode`.
The bundled test settings use `恒创联众` / `100001`. Use a paired signature and
template available in your console, with variables `code` and `min`. Test with
a bound number. For public launch, confirm the configured signature is available
for normal sending in the console. The provider sends a locally generated code,
and the existing backend verifies it against the contract-bound hash.

Run `npm run sms:check` and restart after changing the environment. H5 and the
mini program use the same endpoints. Set `SMS_PROVIDER=tencent` to use Tencent.

## Tencent Cloud contract verification

Use the Tencent Cloud SMS console to enable domestic SMS, complete the required
qualifications, purchase a package, and obtain an approved sign and verification
template. The default template contains one variable, the verification code:

`您的验证码为{1}，用于合同签署手机号验证，5分钟内有效，请勿泄露。`

Copy the relevant `TENCENT*` settings from `.env.example` into the server's `.env`.
For a template with `{1}` for the code and `{2}` for the expiry in minutes,
set `TENCENT_SMS_TEMPLATE_PARAMS=code,minutes`. Run `npm run sms:check` locally
to list missing or malformed settings without printing credentials or sending SMS.
For Tencent API failures, use the server log's provider error code and request ID.
Use the approved sign TEXT (without brackets), template ID, and SMS application's
SDKAppID, not the WeChat AppID. Keep SecretId and SecretKey server-side; grant
the associated cloud account only the SMS permissions it needs.

Run `npm ci` and restart the backend, then publish the updated mini program.
The current client API origin is configured in `front/config.js`; changing local
code does not update that remote server. Configure the production HTTPS origin
as a WeChat request domain. Old clients that lack verification cannot submit new
contracts after this backend change, so coordinate both releases.

`POST /api/contracts/sms` accepts `appId`, `deviceId`, `submissionId`, and `phone`.
It returns a challenge ID, a 60-second resend interval, and a 300-second lifetime.
Send `smsChallengeId` and `smsCode` with the normal contract submission. The server
validates the phone/account/app/contract association and consumes the challenge in
the same database transaction as the contract insert. Idempotent retries of an
already submitted contract continue to work. No separate verification button or
client-side proof is used.

Limits include one request per phone or device per minute. Daily maxima
are 5 per phone, 10 per device, 20 per source IP, and 200 overall, including failed
and in-flight sends. The server uses the socket source IP by default, so a reverse
proxy may cause its users to share the IP allowance. Configure Tencent Cloud's
own spending and sending limits as well. Codes are HMAC-hashed in SQLite, expire
after 5 minutes, and are locked after 5 incorrect attempts. No configured sender
means sending fails closed. Real delivery requires a configured cloud account.

Run offline checks with `node --test test/contract-sms.test.js` from `backend` and
`node --test front/tests/phone-verification.test.js` from the project root.

Official SDK reference: https://cloud.tencent.com/document/product/382/43197

Provides anonymous device initialization for the mini program and a protected device registry API.

## Run

Requires Node.js 20 or newer. From this directory run `npm install`, copy `.env.example` values into your shell or deployment environment, set a strong `ADMIN_PASSWORD` and random `JWT_SECRET` of at least 32 characters, then run `npm start`. The SQLite database is created in `data/app.sqlite` by default; set `DATA_DIR` to a persistent directory in production. Put the service behind HTTPS before connecting the mini program.

Set `front/config.js` `API_BASE_URL` to the HTTPS API origin and add that domain to the mini program's allowed request domains.

## Device API

- `POST /api/device/init` with `{ "appId": "wechat-app-id", "companyName": "公司名称", "deviceId": "cached-id" }` resumes a known active device for that mini program. New user accounts are unique 8-digit numbers beginning with `1`; legacy IDs are migrated with aliases so existing mini-program caches resume the same account.
- `POST /login`, `GET /getInfo`, `GET /getRouters`, and `POST /logout` implement the RuoYi Vue login contract.
- `GET /api/admin/apps` lists mini programs with their company names and device counts.
- `GET /api/admin/devices?pageNum=1&pageSize=10&appId=&keyword=&status=` lists devices and supports filtering by app, device, company, or AppID.
- `PATCH /api/admin/devices/:deviceId/status` with `{ "status": "disabled" }` or `{ "status": "active" }` disables or reactivates a device.
- `POST /api/contracts` accepts a validated contract form, the agreed contract text snapshot, and a PNG signature. It checks the device/app association, assigns a contract number, and saves the contract and signature.
- `POST /api/reports` accepts validated enterprise profile, e-commerce, promotion, and tax fields with the device account and app ID; submissions are saved as history and safely deduplicated by submission ID.
- `GET /api/admin/contracts?pageNum=1&pageSize=10&appId=&keyword=` lists submitted contracts; `GET /api/admin/contracts/:id` returns the saved terms and form snapshot; `GET /api/admin/contracts/:id/signature` returns the signature image.
- `GET /api/admin/contracts/:id/pdf` downloads an authenticated A4 PDF containing the saved contract snapshot and original signature. The bundled Chinese font in `assets/fonts` must be deployed with the backend.
- `GET /api/admin/reports?pageNum=1&pageSize=10&appId=&keyword=` lists enterprise information submissions; `GET /api/admin/reports/:id` returns the full saved submission.

The RuoYi Vue 2 admin client lives in `../admin/ruoyi-ui`. Its administrator token is a 12-hour JWT. Configure a strong, unique admin password and JWT secret; never put them in the mini program or frontend source.
