import Item from '../models/Item';
import Release from '../models/Release';

const text = (status: string) => ({ $eq: ['$status', status] });

// Releases once needed an admin's approval in the system. Brings the ones saved then into today's
// two statuses (models/Release.ts): approved is released; pending, rejected and cancelled never
// left stock, so they become voided, with a note saying which. Run at startup (server.ts); does
// nothing once done. Returns how many releases changed.
export async function removeApprovals(): Promise<number> {
  // Through the driver: these statuses and fields are no longer in the schemas.
  const { modifiedCount } = await Release.collection.updateMany({ status: { $in: ['pending', 'approved', 'rejected', 'cancelled'] } }, [
    {
      $set: {
        status: { $cond: [text('approved'), 'released', 'voided'] },
        voidNote: {
          $switch: {
            branches: [
              { case: text('approved'), then: '' },
              { case: text('pending'), then: 'Was waiting for approval when approvals were removed; never released' },
              { case: text('cancelled'), then: 'Request cancelled; never released' },
            ],
            default: { $concat: ['Request rejected; never released. ', { $ifNull: ['$decisionNote', ''] }] },
          },
        },
        voidedBy: { $cond: [text('approved'), '$$REMOVE', { $ifNull: ['$decidedBy', '$$REMOVE'] }] },
        voidedAt: { $cond: [text('approved'), '$$REMOVE', { $ifNull: ['$decidedAt', '$$NOW'] }] },
      },
    },
  ]);
  // Voided before: only its note has a new name.
  await Release.collection.updateMany({ status: 'voided', voidNote: { $exists: false } }, [{ $set: { voidNote: { $ifNull: ['$decisionNote', ''] } } }]);
  await Release.collection.updateMany({ selfApproved: { $exists: true } }, { $unset: { decidedBy: '', decidedAt: '', selfApproved: '', decisionNote: '' } });
  await Item.collection.updateMany({ pending: { $exists: true } }, { $unset: { pending: '' } });
  return modifiedCount;
}
