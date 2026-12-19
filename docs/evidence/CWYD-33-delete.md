# CWYD-33: delete a document and its chunks

[CWYD-33](https://goncalvesmarques.atlassian.net/browse/CWYD-33) · rule DOM-30 in
`docs/domain-context.md` (with DOM-02 and DOM-19).

## What was verified, and how

| Claim | Evidence |
|---|---|
| `DELETE /documents/{id}` answers `204`; unknown, repeated and other owners' ids answer `404 document_not_found`, indistinguishable from each other | `backend/tests/integration/test_documents_api.py` (real PostgreSQL); requests in `docs/http/documents.http` |
| The document and its chunks leave in one transaction; the others of the same owner stay | `backend/tests/integration/test_postgres_documents.py` |
| A deleted document is never retrieved or cited; deleting the last Ready one leaves nothing to search | `test_postgres_retriever.py`, `test_chat_api.py` (`409 no_ready_documents`) |
| Deleting while `indexing` stops the job quietly: nothing stored, no failure recorded, the document is not recreated (DOM-02) | `test_postgres_documents.py` (service + real PostgreSQL), `tests/unit/test_ingestion.py` |
| The row leaves only after the API answers, a failure keeps it with the backend's message, a list fetched before the deletion is discarded (DOM-19) | `frontend/src/hooks/useDocuments.test.ts`, `DocumentSidebar.test.tsx`, `App.test.tsx` |
| Neutral confirmation inside the row; red only for the failure message | screenshots below, `npm run tokens:audit` (0 missing, 0 drift, 0 hardcoded) |

## Screenshots

Taken with headless Chromium against `VITE_API_MOCKS=true npm run dev`: the real screen
served by the MSW handlers (`frontend/src/mocks`), **not** the Docker Compose stack. The backend
behaviour above is covered by the integration tests; the `.http` file is the manual check against
`docker compose up`. A file with "locked" in its name cannot be deleted in this mode (`503`), to
show the failure state.

| | |
|---|---|
| 1. A delete action on every row, whatever its status | ![1](CWYD-33/1-delete-actions.png) |
| 2. Confirmation inside the row (Delete / Cancel, neutral; focus on Cancel) | ![2](CWYD-33/2-confirm-in-row.png) |
| 3. An answer citing two documents | ![3](CWYD-33/3-answer-with-citations.png) |
| 4. After deleting a cited document: the row is gone, the counts follow, the earlier answer stays in the thread | ![4](CWYD-33/4-after-delete-answer-stays.png) |
| 5. A failed deletion keeps the row and shows the backend's message (red only here) | ![5](CWYD-33/5-delete-error.png) |
| 6. A failed document can be deleted too | ![6](CWYD-33/6-failed-document-confirm.png) |
| 7. Stacked layout at 390 px | ![7](CWYD-33/7-confirm-390.png) |

There is no handoff PNG for deletion (`_docs/design/`), so the icon and the confirmation follow
the existing row and button styles: the `ghost` and `outline` button variants, the status tokens
and the `destructive` token only for the error.
