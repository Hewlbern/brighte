import { useState, useEffect } from "react";
import { gql } from "../api";
import type { Lead } from "../types";

const LEAD_QUERY = `
  query Lead($id: Int!) {
    lead(id: $id) {
      id name email mobile postcode
      services { key createdAt }
      createdAt updatedAt
    }
  }
`;

interface Props {
  leadId: number;
  onBack: () => void;
}

export function LeadDetail({ leadId, onBack }: Props) {
  const [lead, setLead] = useState<Lead | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    gql<{ lead: Lead | null }>(LEAD_QUERY, { id: leadId }).then((res) => {
      if (res.data) setLead(res.data.lead);
      setLoading(false);
    });
  }, [leadId]);

  if (loading) return <p className="loading">Loading lead...</p>;
  if (!lead) return <p className="empty">Lead not found.</p>;

  return (
    <div className="lead-detail">
      <button onClick={onBack} className="back-button">
        &larr; Back to leads
      </button>

      <h2>{lead.name}</h2>

      <div className="detail-grid">
        <div className="detail-card">
          <h3>Contact Information</h3>
          <dl>
            <dt>Email</dt>
            <dd>{lead.email}</dd>
            <dt>Mobile</dt>
            <dd>{lead.mobile}</dd>
            <dt>Postcode</dt>
            <dd>{lead.postcode}</dd>
          </dl>
        </div>

        <div className="detail-card">
          <h3>Service Interests</h3>
          <div className="tag-list">
            {lead.services.map((s) => (
              <span key={s.key} className="tag tag-lg">
                {s.key}
              </span>
            ))}
          </div>
        </div>

        <div className="detail-card">
          <h3>Timestamps</h3>
          <dl>
            <dt>Registered</dt>
            <dd>{new Date(lead.createdAt).toLocaleString()}</dd>
            <dt>Updated</dt>
            <dd>{new Date(lead.updatedAt).toLocaleString()}</dd>
          </dl>
        </div>
      </div>
    </div>
  );
}
