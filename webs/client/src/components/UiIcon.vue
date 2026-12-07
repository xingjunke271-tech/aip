<script setup lang="ts">
withDefaults(defineProps<{ name: string; size?: number }>(), { size: 20 });
const paths: Record<string, string> = {
  logout: "M9 4H4v16h5M13 8l4 4-4 4M8 12h12",
  trophy:
    "M8 3h8v7a4 4 0 0 1-8 0V3ZM8 5H4v3a4 4 0 0 0 4 4m8-7h4v3a4 4 0 0 1-4 4m-4 2v6m-4 1h8",
  keyboard:
    "M3 5h18v14H3V5ZM6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 12h.01M10 12h.01M14 12h.01M18 12h.01M7 16h10",
  "voice-wave": "M4 10v4m4-7v10m4-14v18m4-14v10m4-7v4",
  play: "M8 5v14l11-7-11-7Z",
  pause: "M9 5v14m6-14v14",
  plus: "M12 4v16M4 12h16",
  spark: "m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3Z",
  globe: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20Z",
  compass: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM16 8l-3 5-5 3 3-5 5-3Z",
  chat: "M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l-1 1V11.5a9 9 0 0 1 18 0ZM8 10h8M8 14h5",
  heart:
    "M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z",
  store:
    "M3 9 5 3h14l2 6v3a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0V9Zm2 6v6h14v-6M9 21v-5h6v5M3 9h18",
  user: "M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a8 8 0 0 1 16 0v2",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  back: "m14 5-7 7 7 7",
  "chevron-left": "m15 5-7 7 7 7",
  "chevron-right": "m9 5 7 7-7 7",
  gift: "M4 8h16a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Zm1 4v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6M12 8v12m0-12H8.5A2.5 2.5 0 1 1 11 5.5L12 8Zm0 0h3.5A2.5 2.5 0 1 0 13 5.5L12 8Z",
  camera: "M8 6l2-2h4l2 2h3a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h3Zm7.5 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0Z",
  image:
    "M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM3 17l6-6 4 4 3-3 5 5M8 7h.01",
  "image-lock": "M20 10V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h6M4 16l5-5 3 3M8 8h.01M15 15h6v6h-6zM16 15v-2a2 2 0 0 1 4 0v2",
  video:
    "M4 5h11a1 1 0 0 1 1 1v12H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm12 5 5-3v10l-5-3",
  crown: "m3 5 4 5 5-7 5 7 4-5-2 14H5L3 5Zm2 10h14",
  coin: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-7-4h-3a2 2 0 0 0 0 4h2a2 2 0 0 1 0 4h-3m2-10v12",
  diamond: "m3 8 4-5h10l4 5-9 13L3 8Zm0 0h18M7 3l5 18L17 3M7 3l5 5 5-5",
  mail: "M3 5h18v14H3zM3 6l9 7 9-7",
  lock: "M6 10h12a1 1 0 0 1 1 1v9H5v-9a1 1 0 0 1 1-1Zm2 0V6a4 4 0 0 1 8 0v4m-4 4v3",
  eye: "M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Zm13 0a3 3 0 1 0-6 0 3 3 0 0 0 6 0Z",
  "eye-off": "m3 3 18 18M10 6.2a11 11 0 0 1 2-.2c6.4 0 10 6 10 6a16 16 0 0 1-3 3.4M6.4 7.6A16 16 0 0 0 2 12s3.6 6 10 6c1.6 0 3.1-.4 4.4-1M10 10a3 3 0 0 0 4 4",
  check: "m5 12 4 4L19 6",
  close: "m6 6 12 12M6 18 18 6",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5",
  send: "m22 2-7 20-4-9L2 9 22 2ZM11 13 22 2",
  book: "M12 5v16M3 3c4 0 6 0 9 2 3-2 5-2 9-2v16c-4 0-6 0-9 2-3-2-5-2-9-2V3Z",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2",
  mic: "M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0V5Zm-3 6v1a6 6 0 0 0 12 0v-1M12 18v4m-4 0h8",
  speaker: "M3 9h4l5-4v14l-5-4H3V9Zm13-1a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14",
  phone:
    "M5 3h4l2 5-3 2a15 15 0 0 0 6 6l2-3 5 2v4a2 2 0 0 1-2 2C10 21 3 14 3 5a2 2 0 0 1 2-2Z",
  download: "M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4",
  sliders: "M2 7h4m5 0h11M2 17h11m5 0h4M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Zm7 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z",
  shield: "m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3Zm-4 9 3 3 5-6",
  settings:
    "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2",
};
</script>
<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.6"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <g v-if="name === 'more'" fill="currentColor" stroke="none">
      <circle cx="5" cy="12" r="1.6" />
      <circle cx="12" cy="12" r="2.2" />
      <circle cx="19" cy="12" r="1.6" />
    </g>
    <path v-else :d="paths[name] || paths.spark" />
  </svg>
</template>

