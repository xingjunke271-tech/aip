# AIP 发布包

发布包包含后端及依赖镜像、前后台静态页面和生产 Compose。适用于 Linux x86_64，前后台静态文件分别位于 `client/` 和 `admin/`。HTTPS 和反向代理由外层网关提供。

## 解压和填写配置

上传 `aip-prod-*-linux-amd64.tar.gz` 后解压，进入解压出的目录。以下命令均在该目录执行。

```bash
docker load -i docker-images.tar
umask 077
test -f .env.aip-prod || cp compose.aip-prod.env.example .env.aip-prod
```

填写 `.env.aip-prod` 的数据库、Redis、JWT、AI 加密和对象存储配置。已有部署请沿用原有凭据，并使用本次发布包模板中的镜像标签。

首次部署时，为 PostgreSQL 和两个 Redis 分别运行 `openssl rand -hex 32` 生成密码。JWT 签名密钥用 `openssl rand -base64 32 | tr '+/' '-_' | tr -d '='` 生成，AI 加密密钥另行运行 `openssl rand -base64 32` 生成。

## 启动后端

迁移成功后再启动 API 和 AI Worker。

```bash
compose() { docker compose -p aip-prod --env-file .env.aip-prod -f compose.aip-prod.yaml "$@"; }

compose config --quiet &&
  compose up -d --pull never --wait --wait-timeout 120 postgres redis queue-redis &&
  compose run --rm --no-deps migrate &&
  compose up -d --pull never --wait --wait-timeout 120 api ai-worker

compose ps
```

## 外层代理

网页和 API 使用同源入口，部署配置无需填写 `AIP_WEB_ORIGIN`。使用普通 HTTP 通过 IP 测试登录时，在服务器的 `.env.aip-prod` 设置 `AIP_HTTP_TEST_HOST=192.0.2.10:8080`，替换为浏览器地址栏的实际 IP 和端口，默认 80 端口省略。按原方式更新后生效。HTTPS 部署无需设置此项。

同机代理将两端的 `/api/` 转发到 `http://127.0.0.1:13000`。客户端的 `/api/v1/ws` 保留 WebSocket Upgrade 请求头。代理应覆盖 `X-Forwarded-For` 为真实客户端 IP。站点和转发示例见 [aip-sites.nginx.conf](../deploy/aip-sites.nginx.conf)。

默认仅在宿主机回环地址发布 API。按需通过 `AIP_API_PORT` 调整端口。做多副本时，可设为端口范围并把实际分配的端口加入外层代理上游。代理若和 API 位于同一个 Docker 网络，也可直接访问 `api:3000`，并将 `AIP_TRUSTED_PROXY_CIDRS` 设为代理的实际源地址。

从带内置网关的版本更新时，先确认外层代理可以直连新版 API，再停止并移除旧的 `gateway` 容器。

## 已有测试环境快速更新

已有 Compose 项目位于 `/home/install/aip` 时，可用 [update-aip.sh](../deploy/update-aip.sh) 更新直连 API 包。脚本先迁移并等待后端就绪，再替换 `admin` 和 `client`。全部成功后删除旧页面、压缩包和解压目录。失败时保留更新包供重试。

```bash
bash update-aip.sh /path/to/aip-update-20261125-direct-api-linux-amd64.tar.gz
```

## 网页端创建管理员

首次使用空库时，限制后台访问范围后通过 HTTPS 打开后台首页。页面会显示「创建管理员」，账号固定为 `admin`，在网页设置密码即可创建并登录。已有管理员时，页面直接显示登录表单。

服务启动异常时，可用 `compose logs --tail 80 api ai-worker` 查看日志。
