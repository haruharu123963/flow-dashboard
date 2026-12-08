import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'チームの流れ',
  description: 'ボードの作業項目から、計画どおりに進んでいるか・いつ終わりそうかを見るダッシュボード（架空のデータ）',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link href="https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@400;700&display=swap" rel="stylesheet" />
      </head>
      <body>{children}</body>
    </html>
  )
}
