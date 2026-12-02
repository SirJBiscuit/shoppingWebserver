import { Tag } from 'lucide-react';
import AdminFloatShell from './AdminFloatShell';
import PriceReviewPanel from './PriceReviewPanel';

/**
 * ReviewFloatPanel — price review as a rail float panel. Wraps the same
 * PriceReviewPanel the old /admin tab used.
 */
const ReviewFloatPanel = ({ onClose }) => (
  <AdminFloatShell icon={Tag} accent="emerald" title="Price Review" width={760} onClose={onClose} panelId="review">
    <div className="p-4">
      <PriceReviewPanel />
    </div>
  </AdminFloatShell>
);

export default ReviewFloatPanel;
