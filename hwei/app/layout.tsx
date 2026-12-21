import './globals.css'
import localFont from 'next/font/local'
import { Analytics } from "@vercel/analytics/next"

const atkinsonHyperlegible = localFont({
  src: './fonts/AtkinsonHyperlegibleNext-Variable.ttf',
  weight: '200 800',
  style: 'normal',
  display: 'swap',
  fallback: ['Arial', 'sans-serif'],
})

export const metadata = {
  title: 'Howard Wei | Software Engineer',
  description: 'Howard Wei is an Associate Software Engineer at Cytokinetics working on multi-agent AI, clinical data workflows, and scientific visualization.',
  keywords: ['Software Engineering', 'Machine Learning', 'Clinical Data', 'LangChain', 'AWS', 'Python', 'TypeScript'],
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
      <body className={`${atkinsonHyperlegible.className} min-h-screen transition-colors duration-300`}>
        {children}
        <Analytics />
      </body>
    </html>
  )
}
