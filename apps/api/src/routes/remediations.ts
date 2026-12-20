import type { FastifyPluginAsync } from 'fastify';
import {
  CreateRemediationRequestSchema,
  UpdateRemediationRequestSchema,
} from '@accesspulse/shared';
import { redactFramePrivacy } from '../analysis/index.js';
import { requireAuth } from '../services/auth-service.js';
import { ServiceError } from '../services/errors.js';
import {
  attachRemediationAfterFrame,
  createRemediationCase,
  resolveRemediationUrls,
  updateRemediationCase,
} from '../services/remediation-service.js';
import type { StorageBundle } from '../storage/index.js';

const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_AFTER_FRAME_BYTES = 10 * 1024 * 1024; // 10 MB

function detectSavedImageFormat(
  buffer: Buffer,
  fallbackMime: string,
): { ext: string; contentType: string } {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: '.jpg', contentType: 'image/jpeg' };
  }
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return { ext: '.png', contentType: 'image/png' };
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: '.webp', contentType: 'image/webp' };
  }
  const lower = fallbackMime.toLowerCase();
  if (lower === 'image/png') return { ext: '.png', contentType: 'image/png' };
  if (lower === 'image/webp') return { ext: '.webp', contentType: 'image/webp' };
  return { ext: '.jpg', contentType: 'image/jpeg' };
}

export const remediationsRoutes =
  (storage: StorageBundle, options?: { dataDir?: string }): FastifyPluginAsync =>
  async (app) => {
    app.get<{ Params: { auditId: string } }>(
      '/api/audits/:auditId/remediations',
      async (req, reply) => {
        const audit = await storage.repo.getAudit(req.params.auditId);
        if (!audit) {
          return reply.code(404).send({ error: 'Audit not found', code: 'AUDIT_NOT_FOUND' });
        }

        const list = await storage.repo.listRemediationsByAudit(audit.auditId);
        const remediations = list.map((rem) => resolveRemediationUrls(rem, storage.media));
        return { remediations };
      },
    );

    app.post('/api/remediations', async (req, reply) => {
      const authUser = await requireAuth(req, reply, storage, options);
      if (!authUser) return;

      const parsed = CreateRemediationRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'Invalid remediation creation payload.',
          code: 'INVALID_REMEDIATION_REQUEST',
          details: parsed.error.flatten(),
        });
      }

      try {
        const remediation = await createRemediationCase(storage.repo, storage.media, {
          findingId: parsed.data.findingId,
          beforeAuditId: parsed.data.beforeAuditId,
          institutionNote: parsed.data.institutionNote,
          actorUid: authUser.uid,
        });
        return reply.code(201).send({ remediation });
      } catch (err) {
        if (err instanceof ServiceError) {
          return reply.code(err.statusCode).send({ error: err.message, code: err.code });
        }
        throw err;
      }
    });

    app.patch<{ Params: { remediationId: string } }>(
      '/api/remediations/:remediationId',
      async (req, reply) => {
        const authUser = await requireAuth(req, reply, storage, options);
        if (!authUser) return;

        const parsed = UpdateRemediationRequestSchema.safeParse(req.body);
        if (!parsed.success) {
          return reply.code(400).send({
            error: 'Invalid remediation update payload.',
            code: 'INVALID_REMEDIATION_UPDATE',
            details: parsed.error.flatten(),
          });
        }

        try {
          const remediation = await updateRemediationCase(storage.repo, storage.media, {
            remediationId: req.params.remediationId,
            status: parsed.data.status,
            institutionNote: parsed.data.institutionNote,
            afterAuditId: parsed.data.afterAuditId,
            actorUid: authUser.uid,
          });
          return { remediation };
        } catch (err) {
          if (err instanceof ServiceError) {
            return reply.code(err.statusCode).send({ error: err.message, code: err.code });
          }
          throw err;
        }
      },
    );

    app.post<{ Params: { remediationId: string } }>(
      '/api/remediations/:remediationId/after-frame',
      async (req, reply) => {
        const authUser = await requireAuth(req, reply, storage, options);
        if (!authUser) return;

        if (!req.isMultipart()) {
          return reply.code(400).send({
            error: 'Expected multipart/form-data upload with a photo file.',
            code: 'MULTIPART_REQUIRED',
          });
        }

        const existing = await storage.repo.getRemediation(req.params.remediationId);
        if (!existing) {
          return reply.code(404).send({
            error: 'Remediation case not found.',
            code: 'REMEDIATION_NOT_FOUND',
          });
        }

        let photoBuf: Buffer | undefined;
        let photoMime = '';

        for await (const part of req.parts()) {
          if (part.type === 'file' && part.fieldname === 'photo') {
            photoBuf = await part.toBuffer();
            photoMime = (part.mimetype || '').toLowerCase();
          } else if (part.type === 'file') {
            await part.toBuffer();
          }
        }

        if (!photoBuf || photoBuf.length === 0) {
          return reply.code(400).send({
            error: 'A non-empty image file is required in the "photo" field.',
            code: 'PHOTO_REQUIRED',
          });
        }

        if (!ALLOWED_IMAGE_MIME_TYPES.has(photoMime)) {
          return reply.code(400).send({
            error: `Unsupported image MIME type: ${photoMime || 'unknown'}. Allowed: image/jpeg, image/png, image/webp.`,
            code: 'INVALID_IMAGE_TYPE',
          });
        }

        if (photoBuf.length > MAX_AFTER_FRAME_BYTES) {
          return reply.code(413).send({
            error: 'Image exceeds the 10 MB maximum size.',
            code: 'IMAGE_TOO_LARGE',
          });
        }

        const redacted = await redactFramePrivacy(photoBuf, photoMime);
        const savedFormat = detectSavedImageFormat(redacted.buffer, photoMime);
        const objectPath = `frames/remediations/${existing.remediationId}-after${savedFormat.ext}`;

        try {
          const resolved = await attachRemediationAfterFrame(storage.repo, storage.media, {
            remediationId: existing.remediationId,
            objectPath,
            buffer: redacted.buffer,
            contentType: savedFormat.contentType,
            actorUid: authUser.uid,
          });
          return reply.code(200).send({
            remediation: resolved,
            privacyBlurredRegions: redacted.blurredRegions,
          });
        } catch (err) {
          if (err instanceof ServiceError) {
            return reply.code(err.statusCode).send({ error: err.message, code: err.code });
          }
          throw err;
        }
      },
    );
  };
