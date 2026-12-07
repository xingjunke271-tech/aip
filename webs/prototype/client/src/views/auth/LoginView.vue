<script setup lang="ts">
import { ref } from "vue";
import { useRouter } from "vue-router";
import { loginPreview } from "../../prototype/auth";
const router = useRouter();
const email = ref("");
const password = ref("");
const error = ref("");
const showPassword = ref(false);
// 校验登录表单并进入个人中心。
function submit() {
  if (!loginPreview(email.value, password.value)) {
    error.value = "邮箱或密码不正确，请重新输入";
    return;
  }
  password.value = "";
  router.replace("/account");
}
// 使用公开的演示凭证填充表单，便于体验登录流程。
function fillDemo() {
  email.value = "demo@aip.test";
  password.value = "aip123456!";
  error.value = "";
}
</script>
<template>
  <div class="page login-page">
    <p class="eyebrow">WELCOME BACK</p>
    <h1>很高兴，又见到你<span class="purple">.</span></h1>
    <p class="muted">登录账号，继续属于你的心动日常。</p>
    <form class="login-form" @submit.prevent="submit">
      <label for="login-email">邮箱</label>
      <input
        id="login-email"
        v-model="email"
        required
        type="email"
        autocomplete="username"
        placeholder="请输入邮箱"
      />
      <label for="login-password">密码</label>
      <div class="password-field">
        <input
          id="login-password"
          v-model="password"
          required
          :type="showPassword ? 'text' : 'password'"
          autocomplete="current-password"
          placeholder="请输入密码"
        /><button
          type="button"
          :aria-pressed="showPassword"
          @click="showPassword = !showPassword"
        >
          {{ showPassword ? "隐藏" : "显示" }}
        </button>
      </div>
      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
      <button class="button primary" type="submit">登录</button>
      <p class="register-link">
        还没有账号？<RouterLink to="/register" class="text-button"
          >立即注册</RouterLink
        >
      </p>
    </form>
    <div class="demo-hint">
      <span>账号：demo@aip.test<br />密码：aip123456!</span
      ><button class="text-button" @click="fillDemo">填入账号</button>
    </div>
  </div>
</template>
<style scoped>
.login-page {
  max-width: 540px;
}
h1 {
  margin: 14px 0;
  font-size: clamp(26px, 4vw, 34px);
}
.login-form {
  display: grid;
  gap: 16px;
  margin-top: 30px;
  padding: 28px;
  border: 1px solid #44334f;
  border-radius: 18px;
  background: #201a29;
}
label {
  font-size: 14px;
}
input {
  width: 100%;
  min-width: 0;
  padding: 14px;
  background: #17131e;
  color: var(--text);
  border: 1px solid #51415e;
  border-radius: 10px;
  font: inherit;
}
.password-field {
  display: flex;
  gap: 10px;
  align-items: center;
}
.password-field button {
  flex-shrink: 0;
  color: var(--muted);
}
.form-error {
  color: #ffb0ba;
  font-size: 13px;
}
.register-link {
  text-align: center;
  font-size: 13px;
  color: var(--muted);
}
.demo-hint {
  margin-top: 20px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.8;
}
@media (max-width: 600px) {
  .login-form {
    padding: 22px 18px;
  }
}
</style>
