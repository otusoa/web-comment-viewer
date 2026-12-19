<template>
  <main class="player" aria-label="プレイヤー">
    <video autoplay muted playsinline aria-label="画面収録映像"></video>
    <div class="controls">
      <button type="button" disabled>全画面</button>
      <button type="button" disabled>画面収録開始</button>
    </div>
    <div class="standby">
      <h1>1F ホール</h1>
      <p>画面収録と全画面表示は準備中です。</p>
      <RouterLink to="/">トップに戻る</RouterLink>
    </div>
  </main>
</template>

<style scoped lang="scss">
.player {
  position: fixed;
  inset: 0;
  display: grid;
  grid-template-rows: auto 1fr;
  overflow: hidden;
  background: var(--player-bg);
  color: var(--on-action);
}

video {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.controls {
  z-index: 2;
  display: flex;
  justify-content: space-between;
  gap: var(--space);
  padding: 1.25rem clamp(var(--space), 5vw, 2.5rem);

  button {
    padding: 0.625rem var(--space);
    border: 0;
    border-radius: var(--radius);
    background: var(--player-control);
    color: var(--player-muted);
    font: inherit;
    cursor: not-allowed;
  }
}

.standby {
  z-index: 1;
  align-self: center;
  padding: var(--space);
  text-align: center;

  h1 {
    margin: 0;
    font-size: 1.5rem;
  }

  p {
    color: var(--player-muted);
  }

  a {
    color: inherit;
    text-underline-offset: 0.2em;
  }
}
</style>
