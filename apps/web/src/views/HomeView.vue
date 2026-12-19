<template>
  <main class="panel">
    <h1>CP-LT<br />コメントビューア</h1>
    <section class="room">
      <h2>1F ホール</h2>
      <div class="actions">
        <RouterLink to="/rooms/1/player">プレイヤー</RouterLink>
        <RouterLink to="/rooms/1/post" class="post">コメント</RouterLink>
      </div>
    </section>
    <RouterLink to="/how">使い方はこちら！</RouterLink>
  </main>
</template>

<style scoped lang="scss">
.room {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space);
  margin-block: var(--panel-padding);
  padding: var(--space);
  background: var(--room-bg);
  border-radius: calc(1.5 * var(--radius));

  h2 {
    margin: 0;
    font-size: 1.125rem;
  }

  @media (max-width: 32rem) {
    flex-direction: column;
  }
}

.actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: calc(var(--space) * 0.625);

  a {
    padding: 0.75rem var(--space);
    border-radius: var(--radius);
    background: var(--primary);
    color: var(--on-action);
    font-size: 0.9375rem;
    text-decoration: none;

    &:hover {
      filter: brightness(0.9);
    }
  }

  .post {
    background: var(--accent);
  }
}
</style>
