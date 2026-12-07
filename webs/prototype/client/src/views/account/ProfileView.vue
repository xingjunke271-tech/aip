<script setup lang="ts">
import { computed, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { account } from "../../prototype/state";
import { registerPreview } from "../../prototype/auth";
import { isValidClientPassword } from '@client/utils/passwordPolicy';
const route = useRoute();
const router = useRouter();
const registering = computed(() => route.path === "/register");
const nickname = ref(registering.value ? "" : account.nickname);
const gender = ref<"男" | "女" | null>(null);
const signature = ref(account.signature);
const avatar = ref(account.avatar);
const email = ref("");
const password = ref("");
const code = ref("");
const adult = ref(false);
const error = ref("");
const codeSent = ref(false);
const loadingAvatar = ref(false);
// 为注册或资料编辑生成一个不同于当前值的昵称。
function randomNickname() {
  const names = [
    "晚风来信",
    "月亮旅人",
    "云朵收藏家",
    "橘子汽水",
    "星河听雨",
    "春日来客",
  ];
  const choices = names.filter((name) => name !== nickname.value);
  nickname.value = choices[Math.floor(Math.random() * choices.length)]!;
}
// 校验并预览本地头像，保存前不改变当前资料。
async function selectAvatar(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  error.value = "";
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 5 * 1024 * 1024
  ) {
    error.value = "请选择 5 MB 以内的 JPG、PNG 或 WebP 图片";
    input.value = "";
    return;
  }
  loadingAvatar.value = true;
  try {
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    const image = new Image();
    image.src = data;
    await image.decode();
    avatar.value = data;
  } catch {
    error.value = "图片无法读取，请换一张试试";
  } finally {
    loadingAvatar.value = false;
    input.value = "";
  }
}
// 保存本轮原型资料；注册仅演示表单验证，不创建真实账号。
function save() {
  error.value = "";
  if (registering.value && !isValidClientPassword(password.value)) {
    error.value = '密码至少 8 位，须包含字母和数字';
    return;
  }
  const value = nickname.value.trim();
  if (!value || Array.from(value).length > 20) {
    error.value = "请输入 1–20 字的昵称";
    return;
  }
  if (registering.value && (!codeSent.value || code.value !== "123456")) {
    error.value = "请获取并填写正确的验证码";
    return;
  }
  if (registering.value && gender.value !== "男" && gender.value !== "女") {
    error.value = "请选择性别";
    return;
  }
  account.nickname = value;
  if (registering.value) {
    account.gender = gender.value;
    registerPreview(email.value, password.value);
    password.value = "";
  }
  if (!registering.value) {
    account.avatar = avatar.value;
    account.signature = signature.value.trim();
  }
  router.push(registering.value ? "/" : "/account");
}
</script>
<template>
  <div class="page profile-page">
    <p class="eyebrow">
      {{ registering ? "HELLO, NEW FRIEND" : "A LITTLE ABOUT YOU" }}
    </p>
    <h1>
      {{ registering ? "开启你的心动日常" : "编辑个人资料"
      }}<span class="purple">.</span>
    </h1>
    <p class="muted">
      {{
        registering
          ? "先想一个喜欢的昵称，让相遇有个开始。"
          : "让每一次相遇，都从认识你开始。"
      }}
    </p>
    <form class="profile-form" @submit.prevent="save">
      <div v-if="!registering" class="avatar-editor">
        <span class="profile-avatar"
          ><img v-if="avatar" :src="avatar" alt="头像预览" /><template v-else>{{
            Array.from(nickname)[0] || "你"
          }}</template></span
        >
        <label class="button secondary"
          >{{ loadingAvatar ? "读取中…" : "更换头像"
          }}<input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            :disabled="loadingAvatar"
            @change="selectAvatar"
        /></label>
        <small class="muted">JPG / PNG / WebP，最大 5 MB</small>
      </div>
      <label for="nickname">昵称 <small>必填 · 最多 20 字</small></label>
      <div class="nickname-field">
        <input
          id="nickname"
          v-model="nickname"
          required
          maxlength="20"
          autocomplete="nickname"
          placeholder="希望怎样称呼你"
        /><button
          type="button"
          class="button secondary"
          @click="randomNickname"
        >
          随机一个
        </button>
      </div>
      <fieldset v-if="registering" class="gender-field">
        <legend>性别 <small>必选</small></legend>
        <div class="gender-options">
          <label v-for="option in (['男', '女'] as const)" :key="option" :class="{ selected: gender === option }">
            <input v-model="gender" type="radio" name="gender" :value="option" required />
            {{ option }}
          </label>
        </div>
        <p class="muted tiny">优先为你推荐异性角色，也可以自由探索。</p>
      </fieldset>
      <template v-if="!registering">
        <label for="signature"
          >个人签名 <small>{{ signature.length }}/80</small></label
        >
        <textarea
          id="signature"
          v-model="signature"
          maxlength="80"
          rows="3"
          placeholder="写一句关于自己的话，也可以留白"
        />
      </template>
      <template v-else>
        <label for="email">邮箱</label
        ><input
          id="email"
          v-model="email"
          type="email"
          required
          autocomplete="email"
          placeholder="you@example.com"
        />
        <label for="password">密码</label
        ><input
          id="password"
          v-model="password"
          type="password"
          required
          minlength="8"
          maxlength="128"
          autocomplete="new-password"
          placeholder="至少 8 位，含字母和数字"
        />
        <label for="code">邮箱验证码</label>
        <div class="nickname-field">
          <input
            id="code"
            v-model="code"
            required
            inputmode="numeric"
            maxlength="6"
            placeholder="6 位验证码"
          /><button
            type="button"
            class="button secondary"
            @click="codeSent = true; code = '123456'"
          >
            获取验证码
          </button>
        </div>
        <label class="adult-check"
          ><input v-model="adult" type="checkbox" required />我已年满 18
          周岁</label
        >
      </template>
      <p v-if="error" role="alert" class="form-error">{{ error }}</p>
      <div class="profile-actions">
        <RouterLink
          :to="registering ? '/login' : '/account'"
          class="button secondary"
          >{{ registering ? "返回登录" : "取消" }}</RouterLink
        ><button class="button primary" :disabled="loadingAvatar">
          {{ registering ? "验证并注册" : "保存资料" }}
        </button>
      </div>
    </form>
  </div>
</template>
<style scoped>
.gender-field { border: 0; padding: 0; margin: 0; min-width: 0; }
.gender-field legend { font-size: 14px; margin-bottom: 12px; }
.gender-field small { color: var(--muted); margin-left: 8px; }
.gender-options { display: flex; gap: 12px; margin-bottom: 10px; }
.gender-options label { flex: 1; display: flex; align-items: center; justify-content: center; gap: 10px; padding: 14px; border: 1px solid #51415e; border-radius: 10px; cursor: pointer; background: #17131e; }
.gender-options label.selected { border-color: #b69ce8; background: #b69ce81a; }
.gender-options input { accent-color: #b69ce8; }
.profile-page {
  max-width: 760px;
}
h1 {
  margin: 12px 0;
}
.profile-form {
  margin-top: 28px;
  padding: 28px;
  border: 1px solid var(--border);
  border-radius: 18px;
  background: #201a29;
  display: grid;
  gap: 14px;
}
label {
  font-size: 14px;
}
label small {
  color: var(--muted);
  margin-left: 8px;
}
input:not([type="checkbox"]):not([type="file"]):not([type="radio"]),
textarea {
  width: 100%;
  min-width: 0;
  padding: 13px;
  background: #17131e;
  color: var(--text);
  border: 1px solid #51415e;
  border-radius: 10px;
  font: inherit;
}
textarea {
  resize: vertical;
}
.nickname-field {
  display: flex;
  gap: 10px;
}
.nickname-field .button {
  flex-shrink: 0;
}
.avatar-editor {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 16px;
  margin-bottom: 12px;
}
.avatar-editor input {
  width: 1px;
  height: 1px;
  position: absolute;
  opacity: 0;
}
.avatar-editor label:focus-within {
  outline: 2px solid #cba4ec;
}
.profile-avatar {
  width: 72px;
  height: 72px;
  border-radius: 50%;
  background: #71528a;
  display: grid;
  place-items: center;
  overflow: hidden;
  font-size: 28px;
}
.profile-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.profile-actions {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  margin-top: 12px;
}
.adult-check {
  display: flex;
  gap: 10px;
  align-items: center;
}
.form-error {
  color: #ffb0ba;
}
@media (max-width: 600px) {
  .profile-form {
    padding: 20px 16px;
  }
  .avatar-editor small {
    width: 100%;
  }
}
</style>
