import { router } from 'expo-router';
import { Action, Page, Type, useDesign } from '../prototype/design';

export default function MembershipReturn() {
  const { text } = useDesign();
  const returnToChat = () => {
    if (process.env.EXPO_OS === 'web' && typeof window !== 'undefined') window.close();
    router.replace('/');
  };
  return (
    <Page title={text('小Q会员', 'Q membership')}>
      <Type weight="600">{text('已返回小Q', 'Back to Q')}</Type>
      <Type muted>{text('请回到原来的聊天查看开通状态。等待支付宝确认后，会员会自动生效。',
        'Return to your original chat to check membership. Q activates it after Alipay confirms payment.')}</Type>
      <Action label={text('返回聊天', 'Return to chat')} onPress={returnToChat} />
    </Page>
  );
}
