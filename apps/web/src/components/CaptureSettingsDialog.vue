<script setup lang="ts">
import IconSettings from '~icons/fluent/settings-24-regular'
import { ref } from 'vue'
import { cursorMode, qualities, surfaces } from '../composables/useCaptureSettings'
import type { useScreenCapture } from '../composables/useScreenCapture'
import XpButton from './xp/XpButton.vue'
import XpConfirmDialog from './xp/XpConfirmDialog.vue'

const props = defineProps<{ capture: ReturnType<typeof useScreenCapture>; presenter?: boolean; showButton: boolean }>()
const { settings, stream, selecting, showWarning, startCapture } = props.capture
const draft = ref({ ...settings.value })
const editing = ref(false)
const restart = ref(false)

function edit() {
  draft.value = { ...settings.value }
  editing.value = true
}

function save() {
  const changed = draft.value.surface !== settings.value.surface || draft.value.quality !== settings.value.quality
    || draft.value.hideCursor !== settings.value.hideCursor
  settings.value = draft.value
  editing.value = false
  restart.value = !!stream.value && changed
}

function reselect() {
  restart.value = false
  void startCapture()
}

function hideNextTime(event: Event) {
  settings.value = { ...settings.value, hideWarning: (event.target as HTMLInputElement).checked }
}
</script>

<template>
  <XpButton v-if="showButton" :disabled="selecting" @click="edit">
    <template #icon><IconSettings /></template>
    詳細設定
  </XpButton>
  <XpConfirmDialog v-if="editing" title="画面収録の詳細設定" confirm-label="保存" @confirm="save" @cancel="editing = false">
    <div class="field-row">
      <label for="surface">優先する共有先</label>
      <select id="surface" v-model="draft.surface">
        <option v-for="(label, key) in surfaces" :key="key" :value="key">{{ label }}</option>
      </select>
    </div>
    <p>資料はブラウザタブ、アプリの実演はウィンドウ、複数アプリの実演は画面全体がおすすめです。</p>
    <div class="field-row">
      <label for="quality">画質</label>
      <select id="quality" v-model="draft.quality">
        <option v-for="(preset, key) in qualities" :key="key" :value="key">{{ preset.label }}</option>
      </select>
    </div>
    <div class="field-row">
      <input id="hide-cursor" v-model="draft.hideCursor" type="checkbox" />
      <label for="hide-cursor">マウスカーソルを収録しない（never）</label>
    </div>
    <p v-if="draft.hideCursor">手元のカーソルは表示されます。ブラウザや共有先によっては映像にもカーソルが映ります。</p>
    <p v-if="stream">現在のカーソル収録：{{ cursorMode(stream.getVideoTracks()[0]?.getSettings()) }}</p>
    <fieldset v-if="presenter">
      <legend>収録開始時の動作</legend>
      <div class="field-row">
        <input id="auto-minimize" v-model="draft.autoMinimize" type="checkbox" />
        <label for="auto-minimize">操作パネルを最小化する</label>
      </div>
      <div class="field-row">
        <input id="auto-pip" v-model="draft.autoPip" type="checkbox" />
        <label for="auto-pip">小窓を自動で開く</label>
      </div>
      <div class="field-row">
        <input id="focus-source" v-model="draft.focusSource" type="checkbox" />
        <label for="focus-source">共有するタブ・ウィンドウを手前に出す</label>
      </div>
      <div class="field-row">
        <input id="auto-fullscreen" v-model="draft.autoFullscreen" type="checkbox" />
        <label for="auto-fullscreen">自動で全画面表示にする</label>
      </div>
      <p v-if="draft.focusSource && draft.autoFullscreen">タブ・ウィンドウの共有時は、登壇者画面の全画面表示より資料への切り替えを優先します。</p>
      <p>画面全体の共有中は、登壇者タブを操作している間だけ映像を隠します。別のタブやアプリに切り替えると、自動で映像が戻ります。</p>
    </fieldset>
    <p><input id="hide-warning" v-model="draft.hideWarning" type="checkbox" /><label for="hide-warning">画面収録の注意を表示しない</label></p>
  </XpConfirmDialog>
  <XpConfirmDialog v-if="restart" title="設定の適用" confirm-label="はい" cancel-label="後で"
    @confirm="reselect" @cancel="restart = false">
    <p>変更した設定を適用するには、画面収録を再開する必要があります。今すぐ画面収録を再開しますか？</p>
  </XpConfirmDialog>
  <XpConfirmDialog v-if="showWarning && stream" title="画面収録についての注意"
    confirm-label="共有先を選び直す" cancel-label="このまま続ける" @confirm="reselect" @cancel="showWarning = false">
    <p>一部の環境では画面収録が途中で停止する場合があります。発表資料をブラウザで開ける場合は、タブの共有をおすすめします。</p>
    <input id="skip-warning" type="checkbox" :checked="settings.hideWarning" @change="hideNextTime" />
    <label for="skip-warning">次回から表示しない</label>
  </XpConfirmDialog>
</template>
