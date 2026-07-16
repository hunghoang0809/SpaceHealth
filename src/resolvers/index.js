import Resolver from '@forge/resolver';
import { handler as triggerScan } from './triggerScan';
import { handler as getDashboardData } from './getDashboardData';
import { handler as getScanStatus } from './getScanStatus';
import { handler as bulkAction } from './bulkAction';
import { getAdminConfig, updateConfig } from './spaceConfig';
import { handler as searchUsers } from './searchUsers';
import { verifyPage, dismissIssue } from './manualAction';

const resolver = new Resolver();

// Placeholder cho S1.2 T2.4.1 - xác nhận invoke() từ frontend tới resolver hoạt động.
resolver.define('ping', () => 'pong');

resolver.define('triggerScan', triggerScan);
resolver.define('getDashboardData', getDashboardData);
resolver.define('getScanStatus', getScanStatus);
resolver.define('bulkAction', bulkAction);
resolver.define('getAdminConfig', getAdminConfig);
resolver.define('updateConfig', updateConfig);
resolver.define('searchUsers', searchUsers);
resolver.define('verifyPage', verifyPage);
resolver.define('dismissIssue', dismissIssue);

export const handler = resolver.getDefinitions();
