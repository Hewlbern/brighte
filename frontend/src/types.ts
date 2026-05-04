export interface Lead {
  id: number;
  name: string;
  email: string;
  mobile: string;
  postcode: string;
  services: ServiceInterest[];
  createdAt: string;
  updatedAt: string;
}

export interface ServiceInterest {
  key: string;
  createdAt: string;
}

export interface ServiceType {
  key: string;
  label: string;
}

export interface LeadsPage {
  items: Lead[];
  total: number;
  limit: number;
  offset: number;
}
