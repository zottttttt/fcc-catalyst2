'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { FlaskConical, RotateCcw } from 'lucide-react'

const links = [
  { href: '/predict',  label: '产率预测',  Icon: FlaskConical },
  { href: '/optimize', label: '反向设计',  Icon: RotateCcw },
]

export default function Nav() {
  const pathname = usePathname()

  return (
    <header className="border-b border-border bg-white/80 backdrop-blur-sm sticky top-0 z-50">
      <div className="max-w-6xl mx-auto px-6 lg:px-12 flex items-center justify-between h-[68px]">
        {/* Logo */}
        <Link href="/predict" className="flex items-center gap-3 group">
          <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-gradient-to-br from-[#0052FF] to-[#4D7CFF] shadow-accent">
            <span className="font-display font-bold text-base leading-none text-white">F</span>
          </div>
          <span className="font-semibold text-base tracking-tight hidden sm:block text-foreground">
            FCC 催化剂平台
          </span>
        </Link>

        {/* Navigation */}
        <nav className="flex items-center gap-2">
          {links.map(({ href, label, Icon }) => {
            const active = pathname === href || pathname.startsWith(href + '/')
            return (
              <Link
                key={href}
                href={href}
                className={`
                  flex items-center gap-2 px-4 py-2 text-base rounded-xl font-medium
                  transition-all duration-200
                  ${active
                    ? 'bg-gradient-to-r from-[#0052FF] to-[#4D7CFF] text-white shadow-accent'
                    : 'text-muted-foreground hover:text-foreground hover:bg-muted'
                  }
                `}
              >
                <Icon size={16} strokeWidth={1.5} />
                <span className="hidden sm:block">{label}</span>
              </Link>
            )
          })}
        </nav>
      </div>
    </header>
  )
}
