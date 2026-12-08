// Browser Request strips Origin on construction. These headers are for in-tab handlers only.
export function demoRequest(input, options) {
  const request = new Request(input, options);
  Object.defineProperty(request, 'headers', {value: new Headers(options?.headers ?? request.headers)});
  return request;
}
