import { useState, useEffect } from 'react';
import { adminApi } from '../adminApi';
import {
  IconStar,
  IconSearch,
  IconSmartphone,
  IconCalendar,
  IconMessage,
  IconRefresh,
  IconCheck,
} from '../icons';

export default function ReviewsView() {
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [ratingFilter, setRatingFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [replyingReviewId, setReplyingReviewId] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [submittingReply, setSubmittingReply] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');

  const loadReviews = async () => {
    setLoading(true);
    try {
      const list = await adminApi.getReviews();
      setReviews(list || []);
    } catch (err) {
      console.error('Failed to load reviews:', err);
      setStatusMessage(`Error: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReviews();
  }, []);

  const getRevId = (rev) => rev.reviewId || rev.id;

  const handleOpenReply = (rev) => {
    setReplyingReviewId(getRevId(rev));
    setReplyText(rev.reply?.text || '');
  };

  const handleSendReply = async (reviewId) => {
    if (!replyText.trim()) return;
    setSubmittingReply(true);
    setStatusMessage('');
    try {
      await adminApi.replyToReview(reviewId, replyText.trim());
      setStatusMessage('Reply posted successfully!');
      // Update local state
      setReviews(prev => prev.map(r => {
        if (getRevId(r) === reviewId) {
          return {
            ...r,
            reply: {
              text: replyText.trim(),
              lastModified: new Date().toISOString()
            }
          };
        }
        return r;
      }));
      setReplyingReviewId(null);
      setReplyText('');
    } catch (err) {
      setStatusMessage(`Error: ${err.message}`);
    } finally {
      setSubmittingReply(false);
    }
  };

  const filteredReviews = reviews.filter(rev => {
    if (ratingFilter !== 'all') {
      const targetRating = parseInt(ratingFilter, 10);
      if (rev.rating !== targetRating) return false;
    }
    if (search.trim()) {
      const s = search.toLowerCase();
      const matchText = (rev.text || '').toLowerCase().includes(s);
      const matchAuthor = (rev.authorName || '').toLowerCase().includes(s);
      const matchDevice = (rev.device || '').toLowerCase().includes(s);
      if (!matchText && !matchAuthor && !matchDevice) return false;
    }
    return true;
  });

  return (
    <div className="admin-view reviews-view">
      <div className="view-header">
        <div>
          <h2 className="view-title">Google Play Store Reviews</h2>
          <p className="view-subtitle">
            Customer feedback preserved permanently across all historical mobile releases.
          </p>
        </div>
        <button className="admin-btn admin-btn-secondary" onClick={loadReviews} disabled={loading}>
          <IconRefresh width={14} height={14} />
          {loading ? 'Refreshing...' : 'Refresh Reviews'}
        </button>
      </div>

      {statusMessage && (
        <div className="status-toast success">
          <IconCheck width={16} height={16} />
          <span>{statusMessage}</span>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="users-controls-card">
        <div className="tabs-row">
          {['all', '5', '4', '3', '2', '1'].map((val) => (
            <button
              key={val}
              className={`tab-btn ${ratingFilter === val ? 'active' : ''}`}
              onClick={() => setRatingFilter(val)}
            >
              {val === 'all' ? 'All Ratings' : `${val} ★`}
            </button>
          ))}
        </div>

        <div className="actions-row">
          <div className="search-box">
            <IconSearch width={15} height={15} style={{ color: 'var(--admin-text-muted)' }} />
            <input
              type="text"
              placeholder="Search reviews by keyword, author, or device..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && <button className="clear-search" onClick={() => setSearch('')}>✕</button>}
          </div>
        </div>
      </div>

      {loading ? (
        <div className="admin-loading-state">
          <div className="admin-skeleton card-skeleton" />
          <div className="admin-skeleton card-skeleton" />
        </div>
      ) : filteredReviews.length === 0 ? (
        <div className="admin-table-card" style={{ textAlign: 'center', padding: '60px 20px' }}>
          <div style={{ marginBottom: 16 }}>
            <IconStar width={40} height={40} color="#f59e0b" />
          </div>
          <h3 style={{ margin: '0 0 8px 0', fontSize: 17, fontWeight: 700 }}>No Reviews Found</h3>
          <p style={{ color: 'var(--admin-text-muted)', maxWidth: 420, margin: '0 auto', fontSize: 13, lineHeight: 1.5 }}>
            No user reviews match your current search or rating filters.
          </p>
        </div>
      ) : (
        <div className="reviews-list">
          {filteredReviews.map((rev) => {
            const revId = getRevId(rev);
            return (
            <div key={revId} className="review-card">
              <div className="review-card-header">
                <div className="author-info">
                  <div className="author-avatar">
                    {rev.authorName ? rev.authorName[0].toUpperCase() : 'U'}
                  </div>
                  <div>
                    <h4 className="author-name">{rev.authorName || 'Anonymous'}</h4>
                    <div className="review-meta">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <IconSmartphone width={12} height={12} /> {rev.device || 'Android Device'}
                      </span>
                      <span>{rev.appVersion ? `v${rev.appVersion}` : 'version unknown'}</span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <IconCalendar width={12} height={12} /> {new Date(rev.lastModified).toLocaleDateString()}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="star-rating">
                  {'★'.repeat(rev.rating)}
                  <span className="empty-stars">{'★'.repeat(5 - rev.rating)}</span>
                </div>
              </div>

              <div className="review-body">
                <p>{rev.text || 'No comment text provided.'}</p>
              </div>

              {/* Developer Reply section */}
              {rev.reply && (
                <div className="developer-reply-box">
                  <div className="reply-header">
                    <span className="reply-badge">Developer Response</span>
                    <span className="reply-date">
                      {new Date(rev.reply.lastModified).toLocaleDateString()}
                    </span>
                  </div>
                  <p className="reply-text">{rev.reply.text}</p>
                </div>
              )}

              {replyingReviewId === revId ? (
                <div className="reply-composer-inline">
                  <textarea
                    rows={3}
                    placeholder="Type your public reply to this user on Google Play..."
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                  />
                  <div className="reply-composer-actions">
                    <button
                      className="admin-btn admin-btn-secondary"
                      onClick={() => setReplyingReviewId(null)}
                      disabled={submittingReply}
                    >
                      Cancel
                    </button>
                    <button
                      className="admin-btn admin-btn-primary"
                      onClick={() => handleSendReply(revId)}
                      disabled={submittingReply || !replyText.trim()}
                    >
                      {submittingReply ? 'Sending to Play...' : 'Post Reply'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="review-card-actions">
                  <button className="admin-btn admin-btn-outline" onClick={() => handleOpenReply(rev)}>
                    <IconMessage width={13} height={13} />
                    {rev.reply ? 'Edit Reply' : 'Reply to User'}
                  </button>
                </div>
              )}
            </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
