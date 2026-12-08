import type { NextConfig } from 'next'

// 静的な HTML に書き出す（サーバーなしで置ける。データはビルドのときに読む）
// GitHub Pages のように /<リポジトリ名>/ の下に置くときは NEXT_BASE_PATH=/<リポジトリ名> でビルドする
const basePath = process.env.NEXT_BASE_PATH || undefined

const nextConfig: NextConfig = {
  output: 'export',
  basePath,
  env: { NEXT_PUBLIC_BASE_PATH: basePath ?? '' }, // ひな形の CSV のリンクに使う
}

export default nextConfig
