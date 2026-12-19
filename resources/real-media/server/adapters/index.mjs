/** Protocol → adapter dispatch. */
import { ApiError } from '../util.mjs';
import { generateAntdigital } from './antdigital.mjs';
import { generateArk } from './ark.mjs';
import { generateDashScope } from './dashscope.mjs';
import { generateOpenAi } from './openai.mjs';

export function adapterFor(protocol) {
  switch (protocol) {
    case 'ark-images':
      return generateArk;
    case 'dashscope-multimodal-images':
      return generateDashScope;
    case 'openai-images':
      return generateOpenAi;
    case 'antdigital-images':
      return generateAntdigital;
    default:
      throw new ApiError('BAD_REQUEST', `不支持的协议：${protocol}`, 400);
  }
}
