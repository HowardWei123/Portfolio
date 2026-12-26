import './globals.css'
import type { Metadata } from 'next'
import localFont from 'next/font/local'
import { Analytics } from "@vercel/analytics/next"

const atkinsonHyperlegible = localFont({
  src: './fonts/AtkinsonHyperlegibleNext-Variable.ttf',
  weight: '200 800',
  style: 'normal',
  display: 'swap',
  fallback: ['Arial', 'sans-serif'],
})

export const metadata: Metadata = {
  title: 'Howard Wei',
  authors: [{ name: 'Howard Wei' }],
  creator: 'Howard Wei',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link rel="icon" href="/favicon.ico" />
      </head>
      <body className={atkinsonHyperlegible.className}>
        {children}
        <Analytics />
      </body>
    </html>
  )
}
