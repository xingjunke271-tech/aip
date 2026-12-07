#!/usr/bin/env bash
set -Eeuo pipefail

install_dir=/home/install/aip

# 输出明确的更新失败原因。
fail() {
  printf '更新失败：%s\n' "$*" >&2
  exit 1
}

if [[ $# -ne 1 ]]; then
  printf '用法：bash %s /path/to/aip-update-YYYYMMDD-direct-api-linux-amd64.tar.gz\n' "${0##*/}" >&2
  exit 2
fi
[[ -f "$1" && ! -L "$1" ]] || fail '找不到更新包，或更新包是符号链接。'
archive=$(realpath -- "$1")
filename=${archive##*/}
[[ "$filename" =~ ^aip-update-([0-9]{8})-direct-api-linux-amd64\.tar\.gz$ ]] || fail '请使用直连 API 的 Linux x86_64 更新包。'
tag=${BASH_REMATCH[1]}
package=${filename%.tar.gz}
env_file="$install_dir/.env.aip-prod"
[[ -d "$install_dir" && -w "$install_dir" ]] || fail "部署目录不存在或不可写：$install_dir"
[[ -r "$env_file" ]] || fail "部署目录缺少现有配置：$env_file"

# 校验随包上传的 SHA-256 文件。只有压缩包时可直接更新。
if [[ -f "$archive.sha256" ]]; then
  read -r expected_hash _ < "$archive.sha256" || [[ -n "$expected_hash" ]] || fail 'SHA-256 文件为空。'
  actual_hash=$(sha256sum < "$archive")
  [[ "$expected_hash" =~ ^[a-fA-F0-9]{64}$ && "${actual_hash%% *}" == "${expected_hash,,}" ]] ||
    fail '更新包 SHA-256 校验不一致。'
fi

exec 9>"$install_dir/.aip-update.lock"
flock -n 9 || fail '已有更新正在运行。'

stage=$(mktemp -d "$install_dir/.aip-update.XXXXXXXX")
payload="$stage/$package"
backup="$stage/previous"
mkdir -- "$backup"
names=(compose.aip-prod.yaml .env.aip-prod admin client)
publishing=0
committed=0

# 只在发布文件失败时恢复旧文件，同时保留压缩包和暂存目录。
on_exit() {
  local status=$? name
  [[ $status -ne 0 ]] || return 0
  if (( committed )); then
    printf '更新已发布，清理未完成。请检查：\n%s\n%s\n' "$archive" "$stage" >&2
    return
  fi
  if (( publishing )); then
    for name in "${names[@]}"; do
      if [[ ! -e "$payload/$name" && ( -e "$install_dir/$name" || -L "$install_dir/$name" ) ]]; then
        mv -T -- "$install_dir/$name" "$payload/$name" || printf '未能移回新版文件：%s\n' "$name" >&2
      fi
      if [[ -e "$backup/$name" || -L "$backup/$name" ]]; then
        mv -T -- "$backup/$name" "$install_dir/$name" || printf '未能恢复旧文件：%s\n' "$name" >&2
      fi
    done
  fi
  printf '更新未完成。已保留更新包和暂存目录，供检查后重试。\n%s\n%s\n' "$archive" "$stage" >&2
}
trap on_exit EXIT

printf '正在解压 %s…\n' "$filename"
tar --no-same-owner --no-same-permissions -xzf "$archive" -C "$stage"
for name in compose.aip-prod.yaml docker-images.tar admin/index.html client/index.html; do
  [[ -s "$payload/$name" && -f "$payload/$name" ]] || fail "更新包缺少文件：$name"
done
[[ -z $(find "$payload" -type l -print -quit) ]] || fail '更新包包含符号链接。'
chmod -R a+rX -- "$payload/admin" "$payload/client"

# 保留部署环境中的凭据和配置，仅更新后端镜像标签。
(
  umask 077
  awk -v tag="$tag" '
    /^[[:space:]]*(export[[:space:]]+)?AIP_IMAGE_TAG[[:space:]]*=/ {
      if (!changed) print "AIP_IMAGE_TAG=" tag
      changed = 1
      next
    }
    { print }
    END { if (!changed) print "AIP_IMAGE_TAG=" tag }
  ' "$env_file" > "$payload/.env.aip-prod"
)
chmod 600 -- "$payload/.env.aip-prod"

# 使用原 Compose 项目名和候选配置，复用现有数据服务。
compose() {
  AIP_IMAGE_TAG="$tag" docker compose -p aip-prod --project-directory "$install_dir" \
    --env-file "$payload/.env.aip-prod" -f "$payload/compose.aip-prod.yaml" "$@"
}

compose config --quiet
printf '正在导入后端镜像…\n'
docker load -i "$payload/docker-images.tar"
[[ $(docker image inspect --format '{{.Os}}/{{.Architecture}}' "aip-backend:$tag") == linux/amd64 ]] ||
  fail '后端镜像标签或平台不匹配。'

printf '正在执行数据库迁移…\n'
compose run --rm --no-deps migrate
printf '正在更新 API 和 AI Worker…\n'
compose up -d --no-deps --pull never --wait --wait-timeout 120 api ai-worker

printf '后端已就绪，正在替换管理后台和客户端…\n'
publishing=1
for name in "${names[@]}"; do
  if [[ -e "$install_dir/$name" || -L "$install_dir/$name" ]]; then
    mv -T -- "$install_dir/$name" "$backup/$name"
  fi
  mv -T -- "$payload/$name" "$install_dir/$name"
done
committed=1

rm -rf -- "$stage"
rm -- "$archive"
printf '更新完成，已清理解压内容、旧页面和压缩包。后端标签：%s\n' "$tag"
