import { useState, useEffect, useCallback } from "react";
import { gql } from "../api";
import type { Lead, LeadsPage, ServiceType } from "../types";

const LEADS_QUERY = `
  query Leads($limit: Int, $offset: Int, $serviceType: String) {
    leads(limit: $limit, offset: $offset, serviceType: $serviceType) {
      items {
        id name email
        services { key }
        createdAt
      }
      total limit offset
    }
  }
`;

const SERVICE_TYPES_QUERY = `query { serviceTypes { key label } }`;

const PAGE_SIZE = 10;

interface Props {
  refreshKey: number;
  onSelectLead: (id: number) => void;
}

export function LeadsList({ refreshKey, onSelectLead }: Props) {
  const [page, setPage] = useState<LeadsPage | null>(null);
  const [serviceTypes, setServiceTypes] = useState<ServiceType[]>([]);
  const [filterService, setFilterService] = useState<string>("");
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    gql<{ serviceTypes: ServiceType[] }>(SERVICE_TYPES_QUERY).then((res) => {
      if (res.data) setServiceTypes(res.data.serviceTypes);
    });
  }, []);

  const fetchLeads = useCallback(async () => {
    setLoading(true);
    const variables: Record<string, unknown> = {
      limit: PAGE_SIZE,
      offset,
    };
    if (filterService) variables.serviceType = filterService;

    const res = await gql<{ leads: LeadsPage }>(LEADS_QUERY, variables);
    if (res.data) setPage(res.data.leads);
    setLoading(false);
  }, [offset, filterService]);

  useEffect(() => {
    fetchLeads();
  }, [fetchLeads, refreshKey]);

  function handleFilterChange(value: string) {
    setFilterService(value);
    setOffset(0);
  }

  const totalPages = page ? Math.ceil(page.total / PAGE_SIZE) : 0;
  const currentPage = page ? Math.floor(page.offset / PAGE_SIZE) + 1 : 1;

  return (
    <div className="leads-list">
      <div className="leads-header">
        <h2>Leads Dashboard</h2>
        <div className="filter-bar">
          <label htmlFor="service-filter">Filter by service:</label>
          <select
            id="service-filter"
            value={filterService}
            onChange={(e) => handleFilterChange(e.target.value)}
          >
            <option value="">All services</option>
            {serviceTypes.map((st) => (
              <option key={st.key} value={st.key}>
                {st.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {loading ? (
        <p className="loading">Loading leads...</p>
      ) : !page || page.items.length === 0 ? (
        <p className="empty">No leads found.</p>
      ) : (
        <>
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>Name</th>
                <th>Email</th>
                <th>Services</th>
                <th>Registered</th>
              </tr>
            </thead>
            <tbody>
              {page.items.map((lead: Lead) => (
                <tr
                  key={lead.id}
                  onClick={() => onSelectLead(lead.id)}
                  className="clickable-row"
                >
                  <td>{lead.id}</td>
                  <td>{lead.name}</td>
                  <td>{lead.email}</td>
                  <td>
                    <div className="tag-list">
                      {lead.services.map((s) => (
                        <span key={s.key} className="tag">
                          {s.key}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td>{new Date(lead.createdAt).toLocaleDateString()}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="pagination">
            <button
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
            >
              Previous
            </button>
            <span>
              Page {currentPage} of {totalPages} ({page.total} total)
            </span>
            <button
              disabled={offset + PAGE_SIZE >= page.total}
              onClick={() => setOffset(offset + PAGE_SIZE)}
            >
              Next
            </button>
          </div>
        </>
      )}
    </div>
  );
}
