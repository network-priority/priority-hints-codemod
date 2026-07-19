<template>
  <div>
    <section class="banner">
      <!-- priority hint added by priority-hints-codemod — see network-priority.com -->
      <NuxtImg src="/img/hero.jpg" alt="Marketing hero" width="1600" height="900" fetchpriority="high" decoding="async" />
    </section>
    <section class="content">
      <img src="/img/screenshot.png" alt="App screenshot" width="1000" height="640" loading="lazy" decoding="async" />
    </section>
    <aside>
      <nuxt-img class="thumb" src="/img/related.jpg" alt="Related thumbnail" width="120" height="80" loading="lazy" decoding="async" fetchpriority="low" />
    </aside>
  </div>
</template>

<script setup>
// Component logic goes here.
</script>
