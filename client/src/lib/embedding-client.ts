import { apiRequest } from './queryClient';

export async function storeConversationEmbedding(
  conversationId: string,
  embedding: number[]
): Promise<void> {
  await apiRequest(`/api/conversations/${conversationId}/embedding`, {
    method: 'POST',
    body: JSON.stringify({ embedding }),
  });
}

export async function searchSimilarConversations(
  embedding: number[],
  limit: number = 5,
  threshold: number = 0.7
): Promise<Array<{ id: string; title: string; similarity: number }>> {
  const response: any = await apiRequest('/api/conversations/search', {
    method: 'POST',
    body: JSON.stringify({ embedding, limit, threshold }),
  });

  return response;
}

export async function getConversationEmbedding(
  conversationId: string
): Promise<number[] | null> {
  try {
    const response: any = await apiRequest(`/api/conversations/${conversationId}/embedding`, {
      method: 'GET',
    });

    return response.embedding;
  } catch (error) {
    return null;
  }
}
