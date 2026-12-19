import { File, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'


import { BrandMark } from '@/components/BrandMark'
import { Eyebrow } from '@/components/Eyebrow'
import { StatusChip } from '@/components/StatusChip'
import { UploadButton } from '@/components/UploadButton'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  ACCEPTED_FORMATS,
  countDocuments,
  formatCounts,
  type DocumentItem,
} from '@/lib/documents'
import type { ListState } from '@/hooks/useDocuments'
import { cn } from '@/lib/utils'

export interface UploadRejection {
  filename: string
  /** Backend message (DOM-01), e.g. ".docx is not supported. Upload a .pdf …". */
  message: string
}

interface DocumentSidebarProps {
  documents: readonly DocumentItem[]
  /**
   * Document id → citation numbers of the latest answer. Undefined before any answer;
   * an empty object when the latest answer cites nothing.
   */
  citations?: Readonly<Record<string, number[]>>
  uploadRejection?: UploadRejection | null
  onUpload?: () => void
  onRetry?: (document: DocumentItem) => void
  /**
   * Asks the owner to confirm inside the row, then calls this. The row stays until the parent
   * drops it from `documents` (DOM-30). Resolves `null` once deleted, or the message to show
   * in the row when it failed.
   */
  onDelete?: (document: DocumentItem) => Promise<string | null>
  /**
   * `loading` until the first fetch answers, `unavailable` when it failed. Neither shows
   * "No documents yet" or counters: the collection is unknown, not empty (DOM-19).
   */
  listState?: ListState
  className?: string
}

export function DocumentSidebar({
  documents,
  citations,
  uploadRejection,
  onUpload,
  onRetry,
  onDelete,
  listState = 'loaded',
  className,
}: DocumentSidebarProps) {
  const counts = countDocuments(documents)
  const hasCitations = citations !== undefined && Object.keys(citations).length > 0

  return (
    // min-w-0: a flex item never shrinks below its min-content width, and a `truncate` file name
    // still counts its full length there. Without it a long name widens the sidebar past its
    // column (horizontal scroll, clipped chips) and the ellipsis never applies (CWYD-29).
    <aside
      aria-label="Documents"
      className={cn(
        'flex min-w-0 flex-1 flex-col gap-5 border-r border-border bg-sidebar px-5 py-6',
        className,
      )}
    >
      <div className="flex items-center gap-2.5">
        <BrandMark />
        <span className="text-body-lg font-bold">Chat With Your Docs</span>
      </div>

      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <Eyebrow>Documents</Eyebrow>
        <span aria-live="polite" className="text-label text-muted-foreground">
          {listState === 'loaded' && formatCounts(counts)}
        </span>
      </div>

      <div className="flex flex-col gap-1.5">
        <UploadButton onClick={onUpload} />
        <span className="text-center text-caption text-muted-foreground">{ACCEPTED_FORMATS}</span>
      </div>

      {uploadRejection && (
        <Alert variant="destructive">
          <AlertTitle>{uploadRejection.filename} wasn't added</AlertTitle>
          <AlertDescription>{uploadRejection.message}</AlertDescription>
        </Alert>
      )}

      <DocumentListBody
        listState={listState}
        documents={documents}
        citations={citations}
        onUpload={onUpload}
        onRetry={onRetry}
        onDelete={onDelete}
      />

      <div className="mt-auto flex flex-col gap-2 text-caption text-muted-foreground">
        {hasCitations && (
          <span className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="size-3 flex-none rounded-xs border-[1.5px] border-highlight-border bg-highlight"
            />
            Highlighted = cited in the latest answer
          </span>
        )}
        {citations !== undefined && !hasCitations && (
          <span>No document is highlighted: the latest answer cites no sources.</span>
        )}
        <span>Only Ready documents can be searched.</span>
      </div>
    </aside>
  )
}

/** The list area: loading, unavailable, empty or the rows (DOM-19). */
function DocumentListBody({
  listState,
  documents,
  citations,
  onUpload,
  onRetry,
  onDelete,
}: Required<Pick<DocumentSidebarProps, 'listState'>> &
  Pick<DocumentSidebarProps, 'documents' | 'citations' | 'onUpload' | 'onRetry' | 'onDelete'>) {
  if (listState === 'loading') {
    return (
      <div aria-busy="true" aria-label="Loading documents" className="flex flex-col gap-2">
        {[0, 1, 2].map((row) => (
          <Skeleton key={row} className="h-11 rounded-lg" />
        ))}
      </div>
    )
  }
  if (listState === 'unavailable') {
    return <p className="m-0 text-label text-muted-foreground">Your documents couldn't be loaded.</p>
  }
  if (documents.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-xl border-[1.5px] border-dashed border-input px-4 py-6 text-center">
        <File aria-hidden="true" strokeWidth={1.75} className="size-6 text-muted-foreground" />
        <p className="m-0 text-body-sm font-semibold">No documents yet</p>
        <p className="m-0 text-label text-muted-foreground">
          Files you upload appear here with their status.
        </p>
      </div>
    )
  }
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {documents.map((document) => (
        <DocumentRow
          key={document.id}
          document={document}
          citedAs={citations?.[document.id]}
          onUpload={onUpload}
          onRetry={onRetry}
          onDelete={onDelete}
        />
      ))}
    </ul>
  )
}

interface DocumentRowProps {
  document: DocumentItem
  citedAs?: number[]
  onUpload?: () => void
  onRetry?: (document: DocumentItem) => void
  onDelete?: (document: DocumentItem) => Promise<string | null>
}

export function DocumentRow({ document, citedAs, onUpload, onRetry, onDelete }: DocumentRowProps) {
  const failed = document.status === 'failed'
  const cited = citedAs !== undefined && citedAs.length > 0
  const { confirming, pending, error, trigger, cancelButton, ask, cancel, confirm } =
    useDeletion(document, onDelete)
  // Transient failures retry by uploading the same file again; permanent ones need another file.
  const fixAction = document.canRetry
    ? onRetry && { label: 'Retry', run: () => onRetry(document) }
    : onUpload && { label: 'Upload another file', run: onUpload }

  return (
    <li
      className={cn(
        'flex min-h-11 gap-2.5 rounded-lg border bg-background px-3 py-2.5',
        failed || cited || confirming ? 'items-start' : 'items-center',
        failed && 'border-destructive-border',
        cited && 'border-[1.5px] border-highlight-border bg-highlight',
      )}
    >
      <File
        aria-hidden="true"
        strokeWidth={1.75}
        className={cn('size-5 flex-none', cited ? 'text-primary' : 'text-muted-foreground')}
      />
      <div className="flex min-w-0 flex-auto flex-col gap-1">
        <span
          className={cn('truncate text-body-sm', cited ? 'font-semibold' : 'font-medium')}
          title={document.filename}
        >
          {document.filename}
        </span>
        {cited && (
          <span className="text-caption font-semibold text-highlight-foreground">
            Cited as source {citedAs.join(', ')}
          </span>
        )}
        {failed && (
          <>
            {document.failureMessage && (
              <span className="text-caption leading-snug text-destructive">
                {document.failureMessage}
              </span>
            )}
            {fixAction && (
              <div className="mt-0.5 flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={fixAction.run}>
                  {fixAction.label}
                </Button>
              </div>
            )}
          </>
        )}
        {confirming && (
          // DOM-30: neutral colors, deleting is not a failure; only a failed deletion is red.
          <div className="mt-0.5 flex flex-col gap-2">
            <span className="text-caption text-muted-foreground">Delete this document?</span>
            {error && (
              <span role="alert" className="text-caption leading-snug text-destructive">
                {error}
              </span>
            )}
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" disabled={pending} onClick={() => void confirm()}>
                {pending ? 'Deleting…' : 'Delete'}
              </Button>
              <Button variant="ghost" size="sm" disabled={pending} onClick={cancel} ref={cancelButton}>
                Cancel
              </Button>
            </div>
          </div>
        )}
      </div>
      <StatusChip status={document.status} />
      {onDelete && !confirming && (
        <Button
          ref={trigger}
          variant="ghost"
          size="sm"
          className="-mr-2 w-11 px-0"
          aria-label={`Delete ${document.filename}`}
          onClick={ask}
        >
          <Trash2 aria-hidden="true" strokeWidth={1.75} />
        </Button>
      )}
    </li>
  )
}

/** Where the in-row deletion is (DOM-30): not asked, asking (after a failure too), or sent. */
type Step = { name: 'idle' } | { name: 'asking'; error: string | null } | { name: 'deleting' }

/**
 * The in-row confirmation of a deletion (DOM-30): ask, then Delete or Cancel. The row is not
 * removed here: the parent drops it once the API confirms, and a failure is shown in the row.
 */
function useDeletion(
  document: DocumentItem,
  onDelete?: (document: DocumentItem) => Promise<string | null>,
) {
  const [step, setStep] = useState<Step>({ name: 'idle' })
  const trigger = useRef<HTMLButtonElement>(null)
  const cancelButton = useRef<HTMLButtonElement>(null)
  const restoreFocus = useRef(false)
  const confirming = step.name !== 'idle'

  // The trigger and the confirmation replace each other: keep the keyboard focus on the row.
  useEffect(() => {
    if (confirming) cancelButton.current?.focus()
    else if (restoreFocus.current) {
      restoreFocus.current = false
      trigger.current?.focus()
    }
  }, [confirming])

  const ask = () => setStep({ name: 'asking', error: null })

  const cancel = () => {
    restoreFocus.current = true
    setStep({ name: 'idle' })
  }

  const confirm = async () => {
    if (!onDelete) return
    setStep({ name: 'deleting' })
    const message = await onDelete(document)
    setStep(message === null ? { name: 'idle' } : { name: 'asking', error: message })
  }

  return {
    confirming,
    pending: step.name === 'deleting',
    error: step.name === 'asking' ? step.error : null,
    trigger,
    cancelButton,
    ask,
    cancel,
    confirm,
  }
}
