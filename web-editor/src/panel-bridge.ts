// 設定ダイアログのタブの表示状態の入れ物。壁紙のように起動直後から状態が変わるものは、画面（Poetic）を読み込む前から
// ここへ書き込む。設定を初めて開いて画面が載った時点で、たまった状態をストアへ一度に流し込む。
export interface BridgeSink<State> { sync(next: Partial<State>): void }

export function createBridge<State extends object>(initial: State) {
  let state = initial;
  let sink: BridgeSink<State> | undefined;
  return {
    get state() { return state; },
    /** 表示状態を更新する。画面がまだなければ、載ったときに反映する。 */
    sync(next: Partial<State>) {
      state = { ...state, ...next };
      sink?.sync(next);
    },
    /** 画面が載った。たまった状態を流し込み、以降は直接ストアへ書く。 */
    attach(target: BridgeSink<State>) {
      sink = target;
      target.sync(state);
    },
  };
}

export type Bridge<State extends object> = ReturnType<typeof createBridge<State>>;
