interface Window {
  turnstile?: {
    render(element: HTMLElement, options: {
      sitekey: string
      action: 'admin_login' | 'cohost_login' | 'room_entry' | 'capture_test' | 'operator_register' | 'operator_reset'
      appearance: 'interaction-only'
      execution: 'render'
      retry: 'never'
      'refresh-expired': 'auto'
      language: 'ja'
      callback(token: string): void
      'before-interactive-callback'(): void
      'expired-callback'(): void
      'timeout-callback'(): void
      'error-callback'(code: string): boolean
    }): string
    remove(id: string): void
  }
}
