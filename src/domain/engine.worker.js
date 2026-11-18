import { processDocument } from "./engine";
import { template } from "./templates";
self.onmessage = async ({ data }) => {
  try {
    const xml = data.template ? await template(data.template) : data.xml;
    const result = await processDocument(xml, data.action);
    self.postMessage({ requestId: data.requestId, result });
  } catch (error) {
    self.postMessage({ requestId: data.requestId, error: error.message });
  }
};
