import { handleApi } from '../worker/api.js';

export default {
  async fetch(request: Request) {
    const url = new URL(request.url);
    const route = url.searchParams.get('__path');
    if (route !== null) {
      url.pathname = '/api/' + route;
      url.searchParams.delete('__path');
      request = new Request(url, request);
    }
    return handleApi(request, {});
  },
};
