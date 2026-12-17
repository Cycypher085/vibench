if (process.env.VIBENCH_TEST_WRAPPED !== '1' && process.env.VIBENCH_TEST_UNLOCKED !== '1') {
  console.error(
    '请用 pnpm test [test/<文件>]，浏览器故事用 pnpm test:stories，构建检查用 pnpm test:build，托管检查用 pnpm test:hosted，联调用 pnpm e2e。',
  );
  process.exit(1);
}
export {};
