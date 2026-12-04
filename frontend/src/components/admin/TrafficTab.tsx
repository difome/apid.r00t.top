import { Fragment, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { fetchTrafficLogs, banIpAdmin } from '@/lib/api'
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { 
  ChevronDown, 
  Ban,
  Search,
  Code,
  FileJson
} from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'

const getCountryFlag = (countryCode: string | null) => {
  if (!countryCode || countryCode === 'XX') return '🏳️';
  return countryCode.toUpperCase().replace(/./g, char => 
    String.fromCodePoint(char.charCodeAt(0) + 127397)
  );
}

const formatLogPayload = (payload: string) => {
  try {
    return JSON.stringify(JSON.parse(payload), null, 2)
  } catch {
    return payload
  }
}

function getOriginalMemeImage(response: string) {
  try {
    const image = JSON.parse(response)?.body?.data?.result?.image
    if (typeof image !== 'string') return null

    const path = new URL(image, 'http://localhost').pathname
    const encoded = /^\/api\/v2\/memes\/image-proxy\/([A-Za-z0-9_-]+)\/meme\.jpg$/.exec(path)?.[1]
    if (!encoded) return null

    const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/')
    const bytes = Uint8Array.from(atob(base64), character => character.charCodeAt(0))
    const original = new URL(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    if (!['http:', 'https:'].includes(original.protocol) || original.username || original.password) return null

    return original.href
  } catch {
    return null
  }
}

export function TrafficTab() {
  const queryClient = useQueryClient()
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({})

  const { data: logs } = useQuery({
    queryKey: ['traffic-logs'],
    queryFn: fetchTrafficLogs,
    refetchInterval: 5000
  })

  const banMutation = useMutation({
    mutationFn: ({ ip, reason }: { ip: string, reason?: string }) => banIpAdmin(ip, reason),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-bans'] })
      queryClient.invalidateQueries({ queryKey: ['traffic-logs'] })
    }
  })

  const toggleRow = (id: number) => {
    setExpandedRows(prev => ({ ...prev, [`t-${id}`]: !prev[`t-${id}`] }))
  }

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="border-b border-border px-5 py-4">
        <h2 className="text-base font-semibold tracking-tight">Request inspector</h2>
      </div>
      <Table className="table-fixed">
        <TableHeader className="bg-secondary/30">
          <TableRow className="border-border hover:bg-transparent">
            <TableHead scope="col" className="w-10"><span className="sr-only">Details</span></TableHead>
            <TableHead scope="col" className="hidden w-40 font-bold text-xs uppercase tracking-wider md:table-cell">Client</TableHead>
            <TableHead scope="col" className="hidden w-20 font-bold text-xs uppercase tracking-wider md:table-cell">Geo</TableHead>
            <TableHead scope="col" className="whitespace-normal font-bold text-xs uppercase tracking-wider">Method & Path</TableHead>
            <TableHead scope="col" className="w-14 text-right font-bold text-xs uppercase tracking-wider">Action</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {logs?.map((log: any) => {
            const isExpanded = expandedRows[`t-${log.id}`] ?? false
            const originalImage = isExpanded && log.response ? getOriginalMemeImage(log.response) : null
            return (
              <Fragment key={log.id}>
                <TableRow onClick={() => toggleRow(log.id)} className={`border-border hover:bg-secondary/30 cursor-pointer ${isExpanded ? 'bg-secondary/20' : ''}`}>
                  <TableCell className="p-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="Request details"
                      aria-expanded={isExpanded}
                      onClick={(event) => { event.stopPropagation(); toggleRow(log.id) }}
                    >
                      <ChevronDown className={`size-4 text-muted-foreground transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                    </Button>
                  </TableCell>
                  <TableCell className="hidden whitespace-normal md:table-cell">
                    <div className="flex flex-col">
                      <span className="wrap-anywhere font-mono text-xs font-bold">{log.ip}</span>
                      <span className="text-[9px] text-muted-foreground truncate max-w-[120px]">{log.userAgent}</span>
                    </div>
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    <div className="flex items-center gap-2">
                      <span className="text-lg">{getCountryFlag(log.country)}</span>
                      <span className="text-[10px] font-bold text-muted-foreground uppercase">{log.country || '??'}</span>
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    <div className="flex items-start gap-2">
                      <Badge variant="outline" className="px-1.5 h-4 text-[8px] font-semibold bg-secondary">{log.method}</Badge>
                      <code
                        className="min-w-0 cursor-text select-text wrap-anywhere font-mono text-xs leading-relaxed text-foreground"
                        onClick={(event) => event.stopPropagation()}
                      >
                        {log.path}
                      </code>
                    </div>
                    <p className="mt-1 wrap-anywhere text-xs text-muted-foreground md:hidden">
                      {log.ip} · {log.country || '??'}
                    </p>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button 
                      variant="ghost" 
                      size="sm" 
                      onClick={(e) => { e.stopPropagation(); banMutation.mutate({ ip: log.ip })}}
                      className="text-red-500 hover:bg-red-500/10 rounded-xl"
                    >
                      <Ban className="w-4 h-4" />
                    </Button>
                  </TableCell>
                </TableRow>
                <AnimatePresence>
                  {isExpanded && (
                    <TableRow className="hover:bg-transparent border-border bg-secondary/20">
                      <TableCell colSpan={5} className="p-0">
                        <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}>
                          <div className="space-y-4 p-4 md:p-6 md:pl-14">
                            {log.response && (
                              <div>
                                <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground mb-2 flex items-center gap-2"><FileJson className="w-3 h-3" /> Response</p>
                                {originalImage && (
                                  <div className="mb-3 whitespace-normal text-xs">
                                    <p className="mb-1 text-muted-foreground">Original image</p>
                                    <a
                                      className="wrap-anywhere font-mono text-primary underline underline-offset-2"
                                      href={originalImage}
                                      target="_blank"
                                      rel="noreferrer"
                                    >
                                      {originalImage}
                                    </a>
                                  </div>
                                )}
                                <pre className="whitespace-pre-wrap wrap-anywhere bg-secondary/40 p-4 rounded-xl text-xs font-mono text-foreground">
                                  {formatLogPayload(log.response)}
                                </pre>
                              </div>
                            )}
                            {log.query && (
                              <div>
                                <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground mb-2 flex items-center gap-2"><Search className="w-3 h-3" /> Query Params</p>
                                <pre className="whitespace-pre-wrap wrap-anywhere bg-secondary/40 p-4 rounded-xl text-xs font-mono text-foreground">
                                  {formatLogPayload(log.query)}
                                </pre>
                              </div>
                            )}
                            {log.body && (
                              <div>
                                <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground mb-2 flex items-center gap-2"><Code className="w-3 h-3" /> Payload (Body)</p>
                                <pre className="whitespace-pre-wrap wrap-anywhere bg-secondary/40 p-4 rounded-xl text-xs font-mono text-foreground">
                                  {formatLogPayload(log.body)}
                                </pre>
                              </div>
                            )}
                            {!log.response && !log.query && !log.body && <p className="text-xs text-muted-foreground italic">No extra payload found for this request.</p>}
                          </div>
                        </motion.div>
                      </TableCell>
                    </TableRow>
                  )}
                </AnimatePresence>
              </Fragment>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}
