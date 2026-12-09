# 小Q会员与支付宝即刻收直连

小Q为已登录账号提供时长包。会员表单读取已上架商品的档位和人民币价格，支持周、月、季度、年。权益的开始和结束时间来自支付宝，按北京时间展示。到期后可以另购，一周体验按小Q账号限购。原有四个月档不属于即刻收的固定周期。

## 商户配置

1. 在支付宝搜索「即刻收」，在管理小程序完成认证及签约，创建时长包商品（ONE_TIME_DURATION）并配置档位、价格。商品可售后，在详情复制外部商品 ID。
2. 在后端配置 `Q_NOWPAY_PRODUCT_ID` 和 `Q_ALIPAY_APP_ID`。应用须有直连权限并与商品归属匹配。直跑后端时用 `Q_ALIPAY_APP_PRIVATE_KEY_FILE` 和 `Q_ALIPAY_PUBLIC_KEY_FILE` 指向密钥文件。密钥文件支持 PEM 和 Base64 DER。
3. 使用 Compose 部署时，在服务器 `/etc/q/deploy.env` 配置商品 ID 和应用 ID。将应用私钥保存为 `app-private-key.pem`，将支付宝公钥保存为 `alipay-public-key.pem`，放在 `Q_ALIPAY_KEYS_DIR`（默认 `/etc/q/nowpay`）。只有 API 容器只读挂载该目录。目录可设为 `root:10001`、权限 `0750`，密钥文件可设为 `root:10001`、权限 `0640`。
4. 将 `Q_ALIPAY_RETURN_URL` 配置为用户可以访问的 HTTPS 会员返回页。保持 `Q_MEMBERSHIP_ENABLED=false`，待商品可售、凭证验证通过且后端迁移完成，再开启会员。

## 请求与权益

- GET /v1/membership 要求现有 Q Bearer 会话，可附 conversation_id。返回权益、可售档位、该账号待付款入口和每个聊天的免费用量。匿名 GET /v1/ai/status 返回 membership_enabled。服务端使用已登录账号的 Q 用户 ID 作为 `external_buyer_id`，通过 `purchase.consult` 查询权益。
- POST /v1/membership/orders 接收 {sku_id}。服务端核对商品、访问决策和可售档位，持久化用户、商品、档位、回跳地址及请求号，然后调用 purchase.create。同一待确认请求按原参数恢复。支付宝托管页确认最终商品和价格。
- GET /v1/membership/orders/{id} 只向所属账号返回入口状态。确认状态表示服务端通过已验签的 purchase.consult 确认了这个用户的商品权益。记录中的请求号是购买入口请求号。
- 桌面网页可显示支付宝扫码入口，移动网页可打开支付宝。官网下载的安卓 APK 可在选择档位后唤起支付宝，唤起失败时允许重试或用另一台设备扫码。已配置为商店发行的构建不提供支付宝跳转。回跳、客户端时间及浏览器页面状态均不能自行确认权益。支付后由服务端重新查询，页面有限次刷新，也可手动刷新。同一份验签结果最多缓存 15 秒，且在有效区间结束时停止授权。
- 链接过期后先查权益，再确定是否允许重试。网关错误或结果未知时保留原请求；过期且无法判断一周体验是否已使用时，保留待确认状态。下架只影响新增购买，已有权益继续按签名查询结果处理。

免费文字聊天沿用每对话十次 Flash 回答。客户端传稳定的 conversation_id 和 turn_id，同轮次相同请求可恢复已完成回答。会员继续受原有会话、限流及各业务权限约束。

官方说明见 [即刻收直连模式接入指南](https://aipay.alipay.com/docs/vibe-pay/nowpay/direct/nowpay-direct.html)。
