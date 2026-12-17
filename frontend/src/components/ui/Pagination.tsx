import Button from './Button'
import { formatNumber } from '../../utils/format'

export default function Pagination({ page, totalPages, total, onPage }: { page: number; totalPages: number; total: number; onPage: (page: number) => void }) {
  return (
    <div className="pagination">
      <span>
        {formatNumber(total)} {total === 1 ? 'result' : 'results'}
      </span>
      {totalPages > 1 && (
        <span className="pagination-controls">
          <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
            Previous
          </Button>
          <span>
            Page {page} of {totalPages}
          </span>
          <Button variant="secondary" size="sm" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>
            Next
          </Button>
        </span>
      )}
    </div>
  )
}
