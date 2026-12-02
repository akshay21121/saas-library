import { classifyHost, MAIN_SAAS_DOMAIN, type HostClassification } from '@librarypilot/shared';

export function getClientHostClassification(): HostClassification {
  const mainDomain = import.meta.env.VITE_MAIN_SAAS_DOMAIN || MAIN_SAAS_DOMAIN;
  return classifyHost(window.location.host, mainDomain);
}
