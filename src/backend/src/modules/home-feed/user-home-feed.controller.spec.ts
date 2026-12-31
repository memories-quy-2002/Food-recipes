import { BadRequestException } from '@nestjs/common';
import { UserHomeFeedController } from './user-home-feed.controller';

describe('UserHomeFeedController servings', () => {
  it('defaults to four servings and forwards a valid selected amount', async () => {
    const getPersonalizedFeed = jest.fn().mockResolvedValue({ personalized: true, sections: [] });
    const controller = new UserHomeFeedController({ getPersonalizedFeed } as never);
    const user = { id: 42 } as never;

    await controller.getPersonalizedFeed(user);
    await controller.getPersonalizedFeed(user, '6');

    expect(getPersonalizedFeed).toHaveBeenNthCalledWith(1, 42, 4);
    expect(getPersonalizedFeed).toHaveBeenNthCalledWith(2, 42, 6);
  });

  it.each(['0', '25', '2.5', 'nope'])('rejects invalid servings value %s', (servings) => {
    const controller = new UserHomeFeedController({ getPersonalizedFeed: jest.fn() } as never);
    expect(() => controller.getPersonalizedFeed({ id: 42 } as never, servings)).toThrow(BadRequestException);
  });
});
