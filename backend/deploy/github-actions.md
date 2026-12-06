# GitHub Actions 部署（A 方案）

目标机：阿里云 ECS `i-bp1geuh919mhw4cfx5f4`，Ubuntu 22.04，2 vCPU / 2 GiB，公网 `112.124.201.174`。

## 为什么由 CI 构建

2 GiB 内存编译不了这个 Rust 工程（`cargo zigbuild` + Docker 构建会 OOM），所以：

```
GitHub Actions (ubuntu-24.04)
  package-release.sh → 交叉编译 x86_64 glibc 2.36 二进制
  docker build      → q-api:<sha>
  docker save|gzip  → /tmp/q-api-<sha>.tar.gz
        │ scp（不经镜像仓库）
        ▼
服务器：docker load → compose up（镜像名 q-api:<sha>）
```

> 为什么不用镜像仓库：`ghcr.io` 在阿里云杭州拉取大层会卡死（daemon 的 registry-mirrors 只对 Docker Hub 生效）。改成镜像 tar 直接走 SSH，稳定且不依赖第三方 registry。

容器基础镜像是 `debian:bookworm-slim`（glibc 2.36），宿主是 Ubuntu 22.04（glibc 2.35）也能跑——glibc 由容器提供，与宿主无关。

## GitHub 侧需要配置

Secrets（Settings → Secrets and variables → Actions）：

| Secret | 内容 |
| --- | --- |
| `Q_SSH_HOST` | `112.124.201.174` |
| `Q_SSH_USER` | 部署用户（建议 `deploy`，或 `root` 先用着） |
| `Q_SSH_PORT` | `22` |
| `Q_SSH_PRIVATE_KEY` | `q_deploy` 私钥全文（含 BEGIN/END 行） |
| `Q_SSH_KNOWN_HOSTS` | `ssh-keyscan -p 22 112.124.201.174` 的结果 |

Environment：新建 `production`，勾选 **Required reviewers**（人工审批），否则 push 即上线。

## 服务器首次初始化（只需一次）

```bash
# 1) 2 GiB 机器必须加 swap，否则 Postgres 会被 OOM killer 干掉
fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab

# 2) Docker
curl -fsSL https://get.docker.com | sh

# 3) 应用网络（compose 要求固定子网与网关 IP）
docker network create --driver bridge --subnet 172.29.0.0/24 q_application

# 4) 目录与配置
install -d -m 0755 /opt/q/releases /etc/q /etc/q/trusted-host-proxies
install -m 0600 backend/deploy/deploy.env.example /etc/q/deploy.env   # 再逐项填真实值

# 5) 宿主机 Nginx + 证书（复用 backend/deploy/nginx-q-domain.conf）
apt-get install -y nginx certbot python3-certbot-nginx
```

`/etc/q/deploy.env` 必填：`Q_DB_ADMIN_PASSWORD`、`Q_DB_PASSWORD`（各 64 位 hex）、`Q_VIDEO_ENCRYPTION_KEY`、`Q_MCP_ENCRYPTION_KEY`（各 32 字节 Base64，互不复用）、`Q_GATEWAY_APPLICATION_IP=172.29.0.3`、`Q_TRUSTED_HOST_PROXIES_DIR=/etc/q/trusted-host-proxies`、`Q_CORS_ORIGINS`、可选 `DEEPSEEK_API_KEY`。生产保持 `Q_SEED_DEMO=false`、`Q_PAYMENT_*` 留空。

## 发布流程

1. 合并到 `main`
2. `Q deploy` 的 build 作业产出镜像（约 8–12 分钟）
3. `production` 环境等待人工审批
4. deploy 作业：上传 `backend/deploy/` → 服务器执行 `deploy-remote.sh` → 切换 `/opt/q/current` → 起容器 → `curl /health` 连续 60 秒
5. 健康检查失败自动回滚到上一个 release 软链

## 回滚

```bash
ln -sfn /opt/q/releases/<上一个 sha> /opt/q/current
Q_RELEASE=<上一个 sha> docker compose --env-file /etc/q/deploy.env \
  -f /opt/q/current/deploy/compose.yaml -p q up -d --remove-orphans
```

## 已知边界

- 首次部署前，`/var/lib/q/postgres` 必须是空目录；初始化后不能直接换 PostgreSQL 大版本。
- 私有仓库的 GHCR 镜像需要 `GITHUB_TOKEN`（workflow 内已登录，部署结束即登出），不要在服务器上长期保存凭据。
- 2 GiB 内存下 `db(512m) + api(512m) + gateway(64m)` 余量很小，不要在同机跑构建或其它服务。
