import { useState, useEffect, type FormEvent } from "react";
import { gql } from "../api";
import type { ServiceType } from "../types";

const REGISTER_MUTATION = `
  mutation Register($name: String!, $email: String!, $mobile: String!, $postcode: String!, $services: [String!]!) {
    register(name: $name, email: $email, mobile: $mobile, postcode: $postcode, services: $services) {
      id name email
    }
  }
`;

const SERVICE_TYPES_QUERY = `query { serviceTypes { key label } }`;

interface Props {
  onRegistered: () => void;
}

export function RegisterForm({ onRegistered }: Props) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [mobile, setMobile] = useState("");
  const [postcode, setPostcode] = useState("");
  const [selectedServices, setSelectedServices] = useState<string[]>([]);
  const [serviceTypes, setServiceTypes] = useState<ServiceType[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    gql<{ serviceTypes: ServiceType[] }>(SERVICE_TYPES_QUERY).then((res) => {
      if (res.data) setServiceTypes(res.data.serviceTypes);
    });
  }, []);

  function toggleService(key: string) {
    setSelectedServices((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (selectedServices.length === 0) {
      setError("Please select at least one service.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await gql(REGISTER_MUTATION, {
        name,
        email,
        mobile,
        postcode,
        services: selectedServices,
      });

      if (res.errors) {
        setError(res.errors.map((e) => e.message).join("; "));
      } else {
        setSuccess(`Thanks ${name}! Your expression of interest has been submitted.`);
        setName("");
        setEmail("");
        setMobile("");
        setPostcode("");
        setSelectedServices([]);
        onRegistered();
      }
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="register-form">
      <h2>Express Your Interest</h2>

      {error && <div className="alert alert-error">{error}</div>}
      {success && <div className="alert alert-success">{success}</div>}

      <div className="form-group">
        <label htmlFor="name">Full Name</label>
        <input
          id="name"
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Jane Doe"
          required
        />
      </div>

      <div className="form-group">
        <label htmlFor="email">Email</label>
        <input
          id="email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="jane@example.com"
          required
        />
      </div>

      <div className="form-row">
        <div className="form-group">
          <label htmlFor="mobile">Mobile</label>
          <input
            id="mobile"
            type="tel"
            value={mobile}
            onChange={(e) => setMobile(e.target.value)}
            placeholder="0412345678"
            required
          />
        </div>

        <div className="form-group">
          <label htmlFor="postcode">Postcode</label>
          <input
            id="postcode"
            type="text"
            value={postcode}
            onChange={(e) => setPostcode(e.target.value)}
            placeholder="2000"
            maxLength={4}
            required
          />
        </div>
      </div>

      <fieldset className="form-group">
        <legend>Services you're interested in</legend>
        <div className="checkbox-group">
          {serviceTypes.map((st) => (
            <label key={st.key} className="checkbox-label">
              <input
                type="checkbox"
                checked={selectedServices.includes(st.key)}
                onChange={() => toggleService(st.key)}
              />
              {st.label}
            </label>
          ))}
        </div>
      </fieldset>

      <button type="submit" disabled={submitting}>
        {submitting ? "Submitting..." : "Submit Expression of Interest"}
      </button>
    </form>
  );
}
