import express from 'express';

import { ParticipantCardsPdfRenderer } from '../../../../infrastructure/rendering/ParticipantCardsPdfRenderer.js';
import { requireServerComputerExcept } from '../../../../infrastructure/web/middleware/serverOnly.js';
import { catalogsView } from '../../domain/catalogs.js';
import { ParticipantsXlsxExporter } from '../ParticipantsXlsxExporter.js';

/** Most participants one cards request may name (keeps the URL short). */
const MAX_CARD_IDS = 500;

/**
 * @param {unknown} value
 * @returns {string | undefined}
 */
function queryString(value) {
  if (Array.isArray(value)) return queryString(value[0]);
  return typeof value === 'string' ? value : undefined;
}

/**
 * JSON API of the participants module (mounted under /api, behind the same access control,
 * JSON guard and error handler as the rest of the dashboard API).
 *
 *   GET    /retreat                     active retreat + deletion schedule
 *   PUT    /retreat                     { name, startDate, endDate }
 *   POST   /retreat/close               { confirmName }  close now and delete its data
 *   GET    /catalogs                    allergens, intolerances, diets, accessibility needs
 *   GET    /participants?q=&filter=&tableId=&sort=&dir=&order=   list (tableId: id or "none"; dir: asc | desc;
 *                                                         order: chained criteria "accessibility:desc,age:asc", replaces sort/dir)
 *   GET    /participants/export.xlsx?…same query…        Excel file of the current view (not stored)
 *   GET    /participants/cards.pdf?ids=a,b&size=A4|LETTER&flip=long|short&allergies=0|1&download=1   CR80 cards (duplex PDF, not stored)
 *   POST   /participants                full registration, or { quick: true, ... } from the letters screen
 *   GET    /participants/:id            detail
 *   PUT    /participants/:id            edit
 *   POST   /participants/:id/withdraw   dar de baja
 *   POST   /participants/:id/reactivate
 *   PUT    /participants/:id/attendance  { confirmed: true | false }
 *   DELETE /participants/:id            only without assigned letters
 * @param {{ runtime: import('../../../../infrastructure/web/WebRuntime.js').WebRuntime }} options
 * @returns {import('express').Router}
 */
export function createParticipantsRouter({ runtime }) {
  const router = express.Router();
  // "Datos del retiro" (participants, tables, rooms, retreat data) is for the server computer only.
  // Other devices keep what the letters screens need: the retreat name and quick-adding a
  // participant from the assign dialog.
  router.use(
    requireServerComputerExcept(
      (req) => (req.method === 'GET' && req.path === '/retreat') || (req.method === 'POST' && req.path === '/participants' && req.body?.quick === true),
    ),
  );
  const participants = () => runtime.container.useCases.participants;
  const retreat = () => runtime.container.useCases.retreat;

  router.get('/retreat', async (_req, res) => {
    res.json(await retreat().get());
  });
  router.put('/retreat', async (req, res) => {
    res.json(await retreat().update(req.body ?? {}));
  });
  router.post('/retreat/close', async (req, res) => {
    res.json(await retreat().close({ confirmName: req.body?.confirmName }));
  });

  router.get('/catalogs', (_req, res) => {
    res.json(catalogsView());
  });

  /** "accessibility:desc,age" → [{ sort, dir }] (dir defaults to asc; validated by the use case). */
  const parseOrder = (/** @type {string | undefined} */ value) =>
    (value ?? '').split(',').map((part) => part.trim()).filter(Boolean).map((part) => {
      const [sort, dir] = part.split(':');
      return { sort, dir: dir || 'asc' };
    });

  const listQuery = (/** @type {import('express').Request} */ req) => ({
    q: queryString(req.query.q) ?? '',
    filter: queryString(req.query.filter) || 'all',
    tableId: queryString(req.query.tableId) ?? '',
    sort: queryString(req.query.sort) || 'name',
    dir: queryString(req.query.dir) || 'asc',
    order: parseOrder(queryString(req.query.order)),
  });

  router.get('/participants', async (req, res) => {
    res.json(await participants().list(listQuery(req)));
  });
  // Before /participants/:id. Generated on the fly: personal data never lands on disk here.
  router.get('/participants/export.xlsx', async (req, res) => {
    const data = await participants().exportData(listQuery(req));
    const { filename, buffer } = await new ParticipantsXlsxExporter({ timeZone: runtime.container.config.timeZone }).build(data);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(buffer);
  });
  router.get('/participants/cards.pdf', async (req, res) => {
    const ids = (queryString(req.query.ids) ?? '').split(',').map((id) => id.trim()).filter(Boolean).slice(0, MAX_CARD_IDS);
    const { retreat: cardsRetreat, cards } = await participants().cardData({ ids, includeAllergies: queryString(req.query.allergies) !== '0' });
    const { buffer } = await new ParticipantCardsPdfRenderer().render({
      retreat: cardsRetreat,
      cards,
      options: { pageSize: queryString(req.query.size) || 'A4', flip: queryString(req.query.flip) || 'long' },
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${queryString(req.query.download) === '1' ? 'attachment' : 'inline'}; filename="tarjetas-participantes.pdf"`);
    res.setHeader('Cache-Control', 'no-store');
    // Shown in the preview frame of the app itself (the global policy forbids any framing).
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Content-Security-Policy', "frame-ancestors 'self'");
    res.send(buffer);
  });
  router.post('/participants', async (req, res) => {
    const body = req.body ?? {};
    res.status(201).json(await participants().create(body, { quick: body.quick === true }));
  });
  router.get('/participants/:id', async (req, res) => {
    res.json(await participants().get({ id: req.params.id }));
  });
  router.put('/participants/:id', async (req, res) => {
    res.json(await participants().update(req.params.id, req.body ?? {}));
  });
  router.post('/participants/:id/withdraw', async (req, res) => {
    res.json(await participants().withdraw(req.params.id));
  });
  router.put('/participants/:id/attendance', async (req, res) => {
    res.json(await participants().setAttendance(req.params.id, { confirmed: req.body?.confirmed }));
  });
  router.put('/participants/:id/handwritten-letters', async (req, res) => {
    res.json(await participants().setHandwrittenLetters(req.params.id, { count: req.body?.count }));
  });
  router.post('/participants/:id/reactivate', async (req, res) => {
    res.json(await participants().reactivate(req.params.id));
  });
  router.delete('/participants/:id', async (req, res) => {
    res.json(await participants().delete(req.params.id));
  });

  return router;
}
