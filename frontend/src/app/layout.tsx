import type { Metadata } from 'next'
import './globals.css'
import Nav from '@/components/Nav'

export const metadata: Metadata = {
  title: 'FCC 催化剂智能平台',
  description: '基于机器学习的 FCC 催化剂产率预测与反向设计系统',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="zh-CN">
      <body className="min-h-screen bg-background text-foreground font-sans antialiased">
        <Nav />
        <main>{children}</main>
      </body>
    </html>
  )
}
