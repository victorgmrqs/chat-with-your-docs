// Real timers with a short interval: under faked setTimeout the MSW/undici request pipeline
// stalls after the first poll, so fake time would test the harness, not the hook.
import { act, renderHook, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { documentResponse } from '@/mocks/data'
import { mockDb } from '@/mocks/db'
import { deleteUnavailable, documentsUnavailable } from '@/mocks/handlers/documents'
import { server } from '@/mocks/server'

import { useDocuments } from './useDocuments'

const INTERVAL_MS = 40

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe('useDocuments', () => {
  let listRequests = 0

  beforeEach(() => {
    listRequests = 0
    server.events.on('request:start', ({ request }) => {
      if (request.method === 'GET') listRequests += 1
    })
  })

  afterEach(() => {
    server.events.removeAllListeners()
  })

  it('polls while a document is indexing and stops once none is (DOM-19)', async () => {
    mockDb.indexingMs = 60_000
    mockDb.seed(documentResponse({ filename: 'Travel_Expense_Policy.pdf', status: 'indexing' }))

    const { result } = renderHook(() => useDocuments(INTERVAL_MS))

    await waitFor(() => expect(listRequests).toBeGreaterThanOrEqual(3))
    expect(result.current.documents[0].status).toBe('indexing')

    mockDb.finishIndexing()
    await waitFor(() => expect(result.current.documents[0].status).toBe('ready'))

    const afterReady = listRequests
    await pause(INTERVAL_MS * 5)
    expect(listRequests).toBe(afterReady)
  })

  it('does not poll when nothing is indexing', async () => {
    mockDb.seed(documentResponse({ status: 'ready' }))

    const { result } = renderHook(() => useDocuments(INTERVAL_MS))
    await waitFor(() => expect(result.current.documents).toHaveLength(1))
    await pause(INTERVAL_MS * 5)

    expect(listRequests).toBe(1)
  })

  it('keeps polling after a failed fetch while a document is indexing', async () => {
    mockDb.indexingMs = 60_000
    mockDb.seed(documentResponse({ status: 'indexing' }))
    const { result } = renderHook(() => useDocuments(INTERVAL_MS))
    await waitFor(() => expect(result.current.documents[0]?.status).toBe('indexing'))

    server.use(documentsUnavailable({ once: true }))

    await waitFor(() => expect(result.current.loadError).toBe('Database unavailable.'))
    mockDb.finishIndexing()
    await waitFor(() => expect(result.current.documents[0].status).toBe('ready'))
    expect(result.current.loadError).toBeNull()
  })
  describe('remove (DOM-30)', () => {
    it('drops the document only after the API confirms the deletion (DOM-19)', async () => {
      const document = documentResponse()
      mockDb.seed(document)
      let confirm!: () => void
      const gate = new Promise<void>((resolve) => (confirm = resolve))
      server.use(
        http.delete(
          '/api/documents/:id',
          async () => {
            await gate
            return new HttpResponse(null, { status: 204 })
          },
          { once: true },
        ),
      )
      const { result } = renderHook(() => useDocuments(INTERVAL_MS))
      await waitFor(() => expect(result.current.documents).toHaveLength(1))

      let deletion!: Promise<string | null>
      act(() => {
        deletion = result.current.remove(document.id)
      })
      await pause(INTERVAL_MS)
      expect(result.current.documents).toHaveLength(1) // the API has not answered yet

      confirm()
      await act(() => deletion)

      expect(result.current.documents).toEqual([])
    })

    it('deletes the document in the API', async () => {
      const [keep, doomed] = [documentResponse(), documentResponse({ filename: 'Old_Policy.pdf' })]
      mockDb.seed(keep, doomed)
      const { result } = renderHook(() => useDocuments(INTERVAL_MS))
      await waitFor(() => expect(result.current.documents).toHaveLength(2))

      await act(() => result.current.remove(doomed.id))

      expect(result.current.documents.map((d) => d.id)).toEqual([keep.id])
      expect(mockDb.list().map((d) => d.id)).toEqual([keep.id])
    })

    it('keeps the document and resolves with the backend message when the API fails', async () => {
      const document = documentResponse()
      mockDb.seed(document)
      server.use(deleteUnavailable())
      const { result } = renderHook(() => useDocuments(INTERVAL_MS))
      await waitFor(() => expect(result.current.documents).toHaveLength(1))

      await expect(result.current.remove(document.id)).resolves.toBe('Database unavailable.')

      expect(result.current.documents).toHaveLength(1)
    })

    it('treats a 404 as already deleted: the row leaves (an earlier answer was lost)', async () => {
      const document = documentResponse()
      mockDb.seed(document)
      const { result } = renderHook(() => useDocuments(INTERVAL_MS))
      await waitFor(() => expect(result.current.documents).toHaveLength(1))
      mockDb.remove(document.id) // gone in the API, still listed here

      await expect(result.current.remove(document.id)).resolves.toBeNull()

      await waitFor(() => expect(result.current.documents).toEqual([]))
    })

    it('discards a list fetched before the deletion and fetches again (DOM-19)', async () => {
      const document = documentResponse()
      mockDb.seed(document)
      const { result } = renderHook(() => useDocuments(INTERVAL_MS))
      await waitFor(() => expect(result.current.documents).toHaveLength(1))
      let release!: () => void
      const gate = new Promise<void>((resolve) => (release = resolve))
      // This fetch starts before the deletion and answers after it, still listing the document.
      server.use(
        http.get(
          '/api/documents',
          async () => {
            await gate
            return HttpResponse.json([document])
          },
          { once: true },
        ),
      )
      const before = listRequests
      act(() => void result.current.refresh())
      await waitFor(() => expect(listRequests).toBe(before + 1))

      await act(() => result.current.remove(document.id))
      release()

      await waitFor(() => expect(listRequests).toBeGreaterThanOrEqual(before + 2)) // fetched again
      expect(result.current.documents).toEqual([])
    })
  })
})
