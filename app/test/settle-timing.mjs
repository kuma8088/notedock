// 書き込みの待ち（settled-write.mjs の SETTLE_TIMING）を0にしたもの。待ちや見届けを見ない試験で使う。待ちそのものは settled-write.test.mjs で見る。
export const AT_ONCE = Object.freeze({ gap: 0, after: 0, typingFrom: 0, typingTo: 0, typingWait: 0, watch: 0, poll: 1 })
