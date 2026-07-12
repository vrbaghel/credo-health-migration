import axios from 'axios';
import axiosRetry, { exponentialDelay, isNetworkOrIdempotentRequestError } from 'axios-retry';

const fhirClient = axios.create({
  baseURL: 'https://hapi.fhir.org/baseR4',
  timeout: 10_000,
  headers: {
    Accept: 'application/fhir+json',
  },
});

axiosRetry(fhirClient, {
  retries: 3,
  retryDelay: exponentialDelay,
  retryCondition: (error) => {
    if (isNetworkOrIdempotentRequestError(error)) return true;
    const status = error.response?.status;
    return status === 429 || (status !== undefined && status >= 500);
  },
});

export default fhirClient;
