import { useState } from 'react'
import type { FormEvent } from 'react'
import { apiPost } from '../../lib/api'
import { stages, outcomes } from '../../lib/constants'
import { askedNotice } from '../../lib/docStatus'
import type { Stage } from '../../lib/constants'
import type { CaseDocument, CaseEvent, CaseNote } from '../../hooks/useMatch'
import { StageProgress, CaseTimeline } from '../case/CaseParts'
import { NotesThread } from '../case/NotesThread'
import { ProDocumentRow } from './ProDocumentRow'

export type ManagedCase = {
  id: string
  contact_name: string
  stage: Stage
  next_step: string | null
  outcome: string | null
  events: CaseEvent[]
  documents: CaseDocument[]
  notes: CaseNote[]
  unread_notes: number
}


// The professional's controls for one active case: move the stage, set the next step the
// homeowner sees, and keep the document list (homeowner marks sent, professional marks received).
export function CaseManager({ lead, onChanged, canUseHousehold = false }: {
  lead: ManagedCase
  onChanged: () => void
  canUseHousehold?: boolean
}) {
  const firstName = lead.contact_name.split(/\s+/)[0]
  const [stage, setStage] = useState<Stage>(lead.stage)
  const [outcome, setOutcome] = useState(lead.outcome ?? '')
  const [nextStep, setNextStep] = useState(lead.next_step ?? '')
  const [note, setNote] = useState('')
  const [newDoc, setNewDoc] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [asked, setAsked] = useState<string | null>(null)

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    setSaved(false)
    setAsked(null)
    try {
      await fn()
      onChanged()
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
      return false
    } finally {
      setBusy(false)
    }
  }

  const postUpdate = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await run(() => apiPost(`/leads/${lead.id}/stage`, {
      stage, next_step: nextStep, note, outcome: stage === 'outcome' ? outcome : undefined
    }))
    if (ok) {
      setNote('')
      setSaved(true)
    }
  }

  const addDoc = async (e: FormEvent) => {
    e.preventDefault()
    if (!newDoc.trim()) return
    if (await run(() => apiPost(`/leads/${lead.id}/documents`, { label: newDoc }))) setNewDoc('')
  }

  const received = lead.documents.filter(d => d.received_at && !d.stale).length
  const due = lead.documents.filter(d => d.stale).length
  const generalNotes = lead.notes.filter(n => !n.document_id)
  const unreadAfter = (docId: string | null) => lead.unread_notes > 0 &&
    lead.notes.some(n => n.document_id === docId && n.author_role === 'homeowner')
  const sendNote = async (body: string, documentId: string | null) => {
    await apiPost(`/leads/${lead.id}/notes`, { body, document_id: documentId })
    onChanged()
  }

  return (
    <div className="case-manager">
      <StageProgress stage={lead.stage} outcome={lead.outcome} />
      {error && <div className="error-message">{error}</div>}

      <form className="case-update" onSubmit={postUpdate}>
        <h4>Post an update for {firstName}</h4>
        <div className="form-row">
          <div className="form-group">
            <label htmlFor={`stage-${lead.id}`}>Stage</label>
            <select id={`stage-${lead.id}`} value={stage} onChange={e => setStage(e.target.value as Stage)}>
              {stages.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </div>
          {stage === 'outcome' && (
            <div className="form-group">
              <label htmlFor={`outcome-${lead.id}`}>Outcome</label>
              <select id={`outcome-${lead.id}`} value={outcome} onChange={e => setOutcome(e.target.value)} required>
                <option value="">Choose the outcome</option>
                {outcomes.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
          )}
        </div>
        <div className="form-group">
          <label htmlFor={`next-${lead.id}`}>Next step ({firstName} sees this at the top of their case)</label>
          <input id={`next-${lead.id}`} value={nextStep} onChange={e => setNextStep(e.target.value)} maxLength={300}
            placeholder="e.g. Send the remaining documents by Friday" />
        </div>
        <div className="form-group">
          <label htmlFor={`note-${lead.id}`}>Note for the timeline (optional)</label>
          <textarea id={`note-${lead.id}`} value={note} onChange={e => setNote(e.target.value)} maxLength={500} rows={2}
            placeholder="e.g. Spoke with the lender's negotiator today" />
        </div>
        <button type="submit" className="btn btn-primary btn-small" disabled={busy}>
          {busy ? 'Saving...' : 'Post update'}
        </button>
        {saved && <span className="form-note"> Saved. {firstName} can see it now.</span>}
      </form>

      <div className="case-docs">
        <h4>
          Documents {lead.documents.length > 0 && <span className="lead-readiness">{received} of {lead.documents.length} received{due ? ` · ${due} due for update` : ''}</span>}
        </h4>
        {due > 0 && (
          <button type="button" className="btn btn-primary btn-small" disabled={busy}
            onClick={() => run(async () => {
              const docs = await apiPost<CaseDocument[]>(`/leads/${lead.id}/documents/request-updates`)
              setAsked(askedNotice(firstName, docs.length))
            })}>
            Ask {firstName} for updated copies ({due})
          </button>
        )}
        <div role="status">{asked && <p className="form-note">{asked}</p>}</div>
        {lead.documents.length === 0 ? (
          <p className="empty-state">
            No documents requested yet.{' '}
            {canUseHousehold ? (
              <button type="button" className="btn btn-primary btn-small" disabled={busy}
                onClick={() => run(() => apiPost(`/leads/${lead.id}/documents`, { fromHousehold: true }))}>
                Build the list from {firstName}'s household
              </button>
            ) : (
              <button type="button" className="btn btn-secondary btn-small" disabled={busy}
                onClick={() => run(() => apiPost(`/leads/${lead.id}/documents`, { standard: true }))}>
                Add the standard short-sale list
              </button>
            )}
          </p>
        ) : (
          <ul className="doc-checklist">
            {lead.documents.map(doc => (
              <ProDocumentRow
                key={doc.id}
                caseId={lead.id}
                doc={doc}
                firstName={firstName}
                notes={lead.notes.filter(n => n.document_id === doc.id)}
                unread={unreadAfter(doc.id)}
                onChanged={onChanged}
                onNote={(body, documentId) => sendNote(body, documentId)}
              />
            ))}
          </ul>
        )}
        {lead.documents.length > 0 && canUseHousehold && (
          <button type="button" className="btn-link" disabled={busy}
            onClick={() => run(() => apiPost(`/leads/${lead.id}/documents`, { fromHousehold: true }))}>
            Add anything missing from {firstName}'s household (e.g. after they add someone)
          </button>
        )}
        <form className="add-doc" onSubmit={addDoc}>
          <input value={newDoc} onChange={e => setNewDoc(e.target.value)} maxLength={200}
            placeholder="Add a document, e.g. HOA statement" aria-label="New document" />
          <button type="submit" className="btn btn-secondary btn-small" disabled={busy || !newDoc.trim()}>Add</button>
        </form>
        <p className="form-note">Check a document off once you have it. Ask {firstName} to send files to you directly, not through SonderBe.</p>
      </div>

      <details className="case-notes" open={lead.unread_notes > 0}
        onToggle={e => { if ((e.target as HTMLDetailsElement).open && lead.unread_notes > 0) apiPost(`/leads/${lead.id}/notes/read`).then(onChanged).catch(() => {}) }}>
        <summary>
          Notes with {firstName} ({lead.notes.length}){lead.unread_notes > 0 && <span className="unread-badge">{lead.unread_notes} new</span>}
        </summary>
        <NotesThread notes={generalNotes} viewer="professional" otherName={firstName} onSend={body => sendNote(body, null)} />
        {lead.notes.length > generalNotes.length && (
          <p className="form-note">Notes about a specific document are under that document's Notes link.</p>
        )}
      </details>

      <details>
        <summary>Timeline ({lead.events.length})</summary>
        <CaseTimeline events={lead.events} homeownerLabel={firstName} />
      </details>
    </div>
  )
}
